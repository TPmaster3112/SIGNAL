export type CaptureResolution = 'standard' | 'compact';

export interface CameraDevice {
  deviceId: string;
  label: string;
  kind: 'videoinput';
}

export interface CameraState {
  stream: MediaStream | null;
  device: CameraDevice | null;
  isActive: boolean;
  error: string | null;
  facingMode: 'user' | 'environment';
}

class CameraService {
  private startRequest = 0;
  // Held in memory for this tab only. Device choice never grants capture permission.
  private preferredDevice = '';
  private resolution: CaptureResolution = 'standard';

  setResolution(resolution: CaptureResolution) {
    this.resolution = resolution;
  }

  getResolution() {
    return this.resolution;
  }

  setPreferredDevice(deviceId: string) {
    this.preferredDevice = deviceId;
  }

  getPreferredDevice() {
    return this.preferredDevice;
  }

  private state: CameraState = {
    stream: null,
    device: null,
    isActive: false,
    error: null,
    facingMode: 'user',
  };

  private listeners: Set<(state: CameraState) => void> = new Set();

  subscribe(listener: (state: CameraState) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    this.listeners.forEach((listener) => listener({ ...this.state }));
  }

  async getDevices(): Promise<CameraDevice[]> {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      return devices
        .filter((d): d is MediaDeviceInfo => d.kind === 'videoinput')
        .map((d, index) => ({
          deviceId: d.deviceId,
          label: d.label || `Camera ${index + 1}`,
          kind: 'videoinput' as const,
        }));
    } catch {
      return [];
    }
  }

  async start(
    deviceId: string = this.preferredDevice,
    facingMode: 'user' | 'environment' = 'user'
  ): Promise<MediaStream | null> {
    if (this.state.stream) this.stop();
    const requestId = ++this.startRequest;
    this.state.error = null;
    this.state.facingMode = facingMode;
    this.notify();

    let acquired: MediaStream | undefined;
    try {
      const constraints: MediaStreamConstraints = {
        video: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          facingMode: deviceId ? undefined : facingMode,
          width: { ideal: this.resolution === 'compact' ? 640 : 1280 },
          height: { ideal: this.resolution === 'compact' ? 360 : 720 },
          frameRate: { ideal: 30 },
        },
        audio: false,
      };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      acquired = stream;
      if (requestId !== this.startRequest) {
        stream.getTracks().forEach((track) => track.stop());
        return null;
      }
      const track = stream.getVideoTracks()[0];
      if (!track || track.readyState === 'ended') throw new Error('Камера отключена.');
      const settings = track.getSettings();

      this.state.stream = stream;
      this.state.device = {
        deviceId: settings.deviceId || '',
        label: track.label || 'Unknown Camera',
        kind: 'videoinput',
      };
      this.state.isActive = true;
      this.notify();

      // Handle stream ending
      track.addEventListener('ended', () => {
        if (this.state.stream === stream) this.stop();
      });

      return stream;
    } catch (error) {
      acquired?.getTracks().forEach(track => track.stop());
      if (requestId !== this.startRequest) return null;
      this.state.device = null;
      this.state.stream = null;
      this.state.error = error instanceof Error ? error.message : 'Failed to start camera';
      this.state.isActive = false;
      this.notify();
      return null;
    }
  }

  stop() {
    this.startRequest++;
    if (this.state.stream) {
      this.state.stream.getTracks().forEach((track) => track.stop());
      this.state.stream = null;
    }
    this.state.isActive = false;
    this.state.device = null;
    this.notify();
  }

  switchCamera() {
    if (this.state.stream) {
      const newFacingMode = this.state.facingMode === 'user' ? 'environment' : 'user';
      this.stop();
      void this.start('', newFacingMode);
    }
  }

  getState(): CameraState {
    return { ...this.state };
  }

  getVideoTrack(): MediaStreamTrack | null {
    return this.state.stream?.getVideoTracks()[0] || null;
  }
}

export const cameraService = new CameraService();
