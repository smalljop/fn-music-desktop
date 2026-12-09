import type { FnMusicAppApi } from '../shared/types';

declare global {
  interface Window {
    fnMusic: FnMusicAppApi;
  }
}

export {};
