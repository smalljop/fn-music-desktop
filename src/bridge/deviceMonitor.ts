/**
 * 音频输出设备热插拔监听（耳机 / 蓝牙音箱断开时自动暂停播放）
 */

export interface DeviceMonitorOptions {
  enabled: boolean;
  isPlaying: () => boolean;
  onAutoPause: () => void;
  onDevicesChanged?: () => void;
}

export class AudioDeviceMonitor {
  private enabled: boolean;
  private knownOutputIds = new Set<string>();
  private initialized = false;
  private listenerAttached = false;
  private pendingCheck: Promise<boolean> = Promise.resolve(false);
  private readonly onDeviceChangeBound = () => {
    void this.handleDeviceChange();
  };

  constructor(private readonly options: DeviceMonitorOptions) {
    this.enabled = options.enabled;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = Boolean(enabled);
  }

  start(): void {
    if (this.listenerAttached) return;
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.enumerateDevices !== 'function'
    ) {
      return;
    }

    this.listenerAttached = true;
    void this.snapshotDevices();

    if (typeof navigator.mediaDevices.addEventListener === 'function') {
      navigator.mediaDevices.addEventListener('devicechange', this.onDeviceChangeBound);
    }
  }

  stop(): void {
    if (!this.listenerAttached) return;
    this.listenerAttached = false;
    if (
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.removeEventListener === 'function'
    ) {
      navigator.mediaDevices.removeEventListener('devicechange', this.onDeviceChangeBound);
    }
  }

  handleDeviceChange(): Promise<boolean> {
    // 串行化并发的 devicechange 回调，避免蓝牙/USB 热插拔连发事件导致快照竞态
    const run = this.pendingCheck.then(() => this.evaluateDeviceChange(), () => this.evaluateDeviceChange());
    this.pendingCheck = run;
    return run;
  }

  private async evaluateDeviceChange(): Promise<boolean> {
    const nextIds = await this.queryOutputDeviceIds();
    if (!this.initialized) {
      this.knownOutputIds = nextIds;
      this.initialized = true;
      return false;
    }

    let removed = false;
    for (const prevId of this.knownOutputIds) {
      if (!nextIds.has(prevId)) {
        removed = true;
        break;
      }
    }
    this.knownOutputIds = nextIds;

    // 无论是否开启断开自动暂停，设备热插拔或系统默认输出端口切换时均即时重同步音频输出路由
    this.options.onDevicesChanged?.();

    if (removed && this.enabled && this.options.isPlaying()) {
      this.options.onAutoPause();
      return true;
    }
    return false;
  }

  private async snapshotDevices(): Promise<void> {
    this.knownOutputIds = await this.queryOutputDeviceIds();
    this.initialized = true;
  }

  private async queryOutputDeviceIds(): Promise<Set<string>> {
    const ids = new Set<string>();
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      for (const dev of devices) {
        if (dev.kind === 'audiooutput' && dev.deviceId && dev.deviceId !== 'default') {
          ids.add(dev.deviceId);
        }
      }
    } catch {
      // 忽略权限或枚举异常
    }
    return ids;
  }
}
