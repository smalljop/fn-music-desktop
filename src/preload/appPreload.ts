import { contextBridge } from 'electron';
import { createAppApi } from './createAppApi';

contextBridge.exposeInMainWorld('fnMusic', createAppApi());
