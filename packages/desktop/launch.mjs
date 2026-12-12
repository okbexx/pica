import { spawn } from 'node:child_process';
import electron from 'electron';

const env = { ...process.env };
for (const name of Object.keys(env)) {
  if (/^(?:ELECTRON_RUN_AS_NODE|NODE_OPTIONS|PICA_DAEMON_TOKEN|T3(?:CODE)?_.*)$/i.test(name)) delete env[name];
}
const child = spawn(electron, [import.meta.dirname, ...process.argv.slice(2)], { env, stdio: 'inherit' });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('exit', (code, signal) => { process.exitCode = code ?? (signal ? 1 : 0); });
