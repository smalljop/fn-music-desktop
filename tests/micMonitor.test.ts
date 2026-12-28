import { describe, expect, it } from 'vitest';
import {
  isKnownMeetingProcess,
  isVoiceDictationProcess,
  parseActiveMicPidsFromPmset,
} from '../src/main/system/MicActivityMonitor';

const SAMPLE_PMSET_OUTPUT = `
2026-12-28 10:34:56 +0800
Listed by owning process:
   pid 541(coreaudiod): [0x0001f9f500019a21] 00:12:50 PreventUserIdleSystemSleep named: "com.apple.audio.90-F2-60-C3-08-45:output.context.preventuseridlesleep"
\tCreated for PID: 3824.
\tResources: audio-out 90-F2-60-C3-08-45:output
   pid 541(coreaudiod): [0x0001fa1200019b11] 00:01:15 PreventUserIdleSystemSleep named: "com.apple.audio.BuiltInMicrophoneDevice:input.context.preventuseridlesleep"
\tCreated for PID: 9102.
\tResources: audio-in BuiltInMicrophoneDevice
   pid 541(coreaudiod): [0x0001fa1200019b12] 00:00:04 PreventUserIdleSystemSleep named: "com.apple.audio.USB:input.context.preventuseridlesleep"
\tCreated for PID: 7777.
\tResources: audio-in USBInput
`;

describe('MicActivityMonitor 麦克风断言解析与防语音输入误触', () => {
  it('仅提取 coreaudiod 的 audio-in 输入断言 PID，忽略 audio-out 与自身进程', () => {
    const pids = parseActiveMicPidsFromPmset(SAMPLE_PMSET_OUTPUT, 7777);
    expect(pids).toEqual([9102]);
    expect(parseActiveMicPidsFromPmset('', 100)).toEqual([]);
  });

  it('精准区分语音输入法/系统听写与会议通话软件', () => {
    expect(isVoiceDictationProcess('/Applications/Typeless.app/Contents/MacOS/Typeless')).toBe(true);
    expect(isVoiceDictationProcess('/System/Library/PrivateFrameworks/CoreSpeech.framework/corespeechd')).toBe(true);
    expect(isVoiceDictationProcess('DictationIM')).toBe(true);
    expect(isVoiceDictationProcess('Superwhisper')).toBe(true);

    expect(isKnownMeetingProcess('/Applications/TencentMeeting.app/Contents/MacOS/TencentMeeting')).toBe(true);
    expect(isKnownMeetingProcess('/Applications/zoom.us.app/Contents/MacOS/zoom.us')).toBe(true);
    expect(isKnownMeetingProcess('/usr/libexec/avconferenced')).toBe(true);
    expect(isVoiceDictationProcess('TencentMeeting')).toBe(false);
  });
});
