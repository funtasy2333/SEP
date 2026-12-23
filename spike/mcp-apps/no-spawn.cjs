// Preload only in the probe subprocess. A launch attempt fails discovery immediately.
const processes = require('node:child_process')
for (const key of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) {
  processes[key] = () => {
    console.error('Unexpected child process during probe: ' + key)
    process.exit(82)
  }
}
require('node:module').syncBuiltinESMExports()
