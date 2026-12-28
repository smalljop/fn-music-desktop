import { execFile } from 'node:child_process';
import { MIC_MONITOR_POLL_INTERVAL_MS } from '../../shared/constants';

/**
 * macOS 零权限会议/通话麦克风活动监听器：
 * - 通过解析 pmset -g assertions 中 coreaudiod 持有的音频输入断言感知外部通话，绝不调用 getUserMedia 点亮麦克风指示灯
 * - 内置语音输入法/系统听写进程排除 + 持续时长门槛防抖，彻底避免日常语音输入打字误暂停音乐
 * - 平时未开启开关或未播歌时完全停表（0 定时器、0 子进程开销）
 */

const DICTATION_PROCESS_KEYWORDS = [
  'dictation',
  'corespeechd',
  'assistantd',
  'siri',
  'typeless',
  'superwhisper',
  'macwhisper',
  'spokenly',
  'wispr',
  'wetype',
  'doubao',
  'whisper',
  'funasr',
  'talon',
];

const KNOWN_MEETING_PROCESS_KEYWORDS = [
  'tencentmeeting',
  'wemeet',
  'zoom.us',
  'caphost',
  'avconferenced',
  'facetime',
  'feishu',
  'lark',
  'dingtalk',
  'teams',
  'webex',
  'discord',
  'slack',
  'wechat',
];

/**
 * 从 pmset -g assertions 文本中提取当前正在占用麦克风输入的外部进程 PID 列表
 */
export function parseActiveMicPidsFromPmset(output: string, selfPid = process.pid): number[] {
  if (!output) return [];
  const lines = output.split(/\r?\n/);
  const pids = new Set<number>();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.includes('(coreaudiod):')) continue;

    const blockLines = [line];
    for (let j = i + 1; j < Math.min(lines.length, i + 5); j++) {
      if (/^\s+pid\s+\d+\(/.test(lines[j]) || /^Kernel Assertions:/i.test(lines[j])) {
        break;
      }
      blockLines.push(lines[j]);
    }
    const block = blockLines.join('\n');
    const isAudioInput =
      /:input\.context\.preventuseridlesleep/i.test(block) ||
      /Resources:\s*audio-in\b/i.test(block);
    if (!isAudioInput) continue;

    const pidMatch = block.match(/Created for PID:\s*(\d+)/i);
    if (pidMatch) {
      const targetPid = Number(pidMatch[1]);
      if (Number.isInteger(targetPid) && targetPid > 0 && targetPid !== selfPid) {
        pids.add(targetPid);
      }
    }
  }

  return Array.from(pids);
}

export function isVoiceDictationProcess(commandName: string): boolean {
  const lower = commandName.trim().toLowerCase();
  if (!lower) return false;
  return DICTATION_PROCESS_KEYWORDS.some((kw) => lower.includes(kw));
}

export function isKnownMeetingProcess(commandName: string): boolean {
  const lower = commandName.trim().toLowerCase();
  if (!lower) return false;
  return KNOWN_MEETING_PROCESS_KEYWORDS.some((kw) => lower.includes(kw));
}

function execFileText(cmd: string, args: string[], timeoutMs = 1200): Promise<string> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs }, (err, stdout) => {
      resolve(err ? '' : String(stdout || ''));
    });
  });
}

export interface MicActivityMonitorCallbacks {
  onAutoPause: () => void;
  onAutoResume: () => void;
}

export class MicActivityMonitor {
  private enabled = false;
  private resumeAfterIdle = true;
  private isMusicPlaying = false;
  private autoPausedByMic = false;
  private userOverrodeDuringCall = false;
  private activeStreak = 0;
  private idleStreak = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private checking = false;
  private readonly pidNameCache = new Map<number, string>();

  constructor(private readonly callbacks: MicActivityMonitorCallbacks) {}

  configure(enabled: boolean, resumeAfterIdle: boolean): void {
    this.enabled = Boolean(enabled);
    this.resumeAfterIdle = Boolean(resumeAfterIdle);
    if (!this.enabled) {
      this.resetState();
    }
    this.syncPollingLoop();
  }

  onPlaybackStateChanged(isPlaying: boolean): void {
    const nextPlaying = Boolean(isPlaying);
    // 通话暂停期间若用户手动恢复播放，尊重用户意图不再重复暂停，直到本轮通话彻底结束
    if (this.autoPausedByMic && !this.isMusicPlaying && nextPlaying) {
      this.autoPausedByMic = false;
      this.userOverrodeDuringCall = true;
    }
    this.isMusicPlaying = nextPlaying;
    this.syncPollingLoop();
  }

  dispose(): void {
    this.stopTimer();
    this.resetState();
  }

  private resetState(): void {
    this.autoPausedByMic = false;
    this.userOverrodeDuringCall = false;
    this.activeStreak = 0;
    this.idleStreak = 0;
  }

  private syncPollingLoop(): void {
    const shouldPoll =
      process.platform === 'darwin' &&
      this.enabled &&
      (this.isMusicPlaying || this.autoPausedByMic || this.userOverrodeDuringCall);

    if (shouldPoll && !this.timer) {
      this.timer = setInterval(() => {
        void this.checkOnce();
      }, MIC_MONITOR_POLL_INTERVAL_MS);
    } else if (!shouldPoll && this.timer) {
      this.stopTimer();
    }
  }

  private stopTimer(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async resolveProcessCommand(pid: number): Promise<string> {
    const cached = this.pidNameCache.get(pid);
    if (cached !== undefined) return cached;
    const out = await execFileText('/bin/ps', ['-p', String(pid), '-o', 'comm='], 800);
    const name = out.trim();
    if (this.pidNameCache.size > 128) {
      this.pidNameCache.clear();
    }
    this.pidNameCache.set(pid, name);
    return name;
  }

  private async checkOnce(): Promise<void> {
    if (this.checking || !this.enabled) return;
    this.checking = true;
    try {
      const pmsetOut = await execFileText('/usr/bin/pmset', ['-g', 'assertions']);
      const rawPids = parseActiveMicPidsFromPmset(pmsetOut);

      let hasKnownMeeting = false;
      let hasGenericCallCandidate = false;

      for (const pid of rawPids) {
        const comm = await this.resolveProcessCommand(pid);
        if (isVoiceDictationProcess(comm)) {
          // 排除语音输入法与系统听写进程
          continue;
        }
        if (isKnownMeetingProcess(comm)) {
          hasKnownMeeting = true;
        } else {
          hasGenericCallCandidate = true;
        }
      }

      const micInCall = hasKnownMeeting || hasGenericCallCandidate;
      if (micInCall) {
        this.idleStreak = 0;
        this.activeStreak += 1;
        // 已知会议应用连续 2 次（~1.8s）快速响应；未知进程需连续 4 次（~5.5s+）以彻底避开短句语音输入
        const requiredStreak = hasKnownMeeting ? 2 : 4;
        if (
          this.isMusicPlaying &&
          !this.autoPausedByMic &&
          !this.userOverrodeDuringCall &&
          this.activeStreak >= requiredStreak
        ) {
          this.autoPausedByMic = true;
          this.callbacks.onAutoPause();
          this.syncPollingLoop();
        }
      } else {
        this.activeStreak = 0;
        this.idleStreak += 1;
        if (this.idleStreak >= 2) {
          this.userOverrodeDuringCall = false;
          if (this.autoPausedByMic) {
            this.autoPausedByMic = false;
            if (this.resumeAfterIdle && !this.isMusicPlaying) {
              this.callbacks.onAutoResume();
            }
          }
          this.syncPollingLoop();
        }
      }
    } finally {
      this.checking = false;
    }
  }
}
