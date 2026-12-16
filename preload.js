const { contextBridge, ipcRenderer, webUtils } = require('electron');

const call = ch => (...args) => ipcRenderer.invoke(ch, ...args);
contextBridge.exposeInMainWorld('api', {
  state: call('state'),
  onState: cb => ipcRenderer.on('state', (_e, s) => cb(s)),
  onSelect: cb => ipcRenderer.on('select', (_e, id) => cb(id)),
  onProgress: cb => ipcRenderer.on('progress', (_e, id, p) => cb(id, p)),
  launch: call('launch'),
  stop: call('stop'),
  restart: call('restart'),
  repair: call('repair'),
  checkUpdates: call('check-updates'),
  cleanOld: call('clean-old'),
  githubToken: call('github-token'),
  updateLauncher: call('update-launcher'),
  installApp: call('install-app'),
  installUpdate: call('install-update'),
  queue: call('queue'),
  pickUpdate: call('pick-update'),
  saveApp: call('save-app'),
  saveSettings: call('save-settings'),
  addFile: call('add-file'),
  dropFiles: call('drop-files'),
  installNew: call('install-new'),
  listInstalled: call('list-installed'),
  importProgram: call('import-program'),
  pickPath: call('pick-path'),
  openFolder: call('open-folder'),
  openLog: call('open-log'),
  removeApp: call('remove-app'),
  uninstallApp: call('uninstall-app'),
  pathForFile: f => webUtils.getPathForFile(f), // drag and drop
});
