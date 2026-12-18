// O backend foi escrito para o runtime Deno da plataforma; em Node só faltam três APIs.
// Instalar este módulo como primeiro import garante que Deno.* exista antes de qualquer chamada.
import tls from 'node:tls';

function toDenoConn(socket) {
  let buffer = Buffer.alloc(0);
  let closed = false;
  const wake = [];
  const flush = () => { while (wake.length && buffer.length) wake.shift()(); };
  socket.on('data', chunk => { buffer = Buffer.concat([buffer, chunk]); flush(); });
  const end = () => { closed = true; wake.splice(0).forEach(fn => fn()); };
  socket.on('end', end);
  socket.on('close', end);
  socket.on('error', end);
  return {
    async read(target) {
      for (;;) {
        if (buffer.length) {
          const n = Math.min(target.byteLength, buffer.length);
          target.set(buffer.subarray(0, n));
          buffer = buffer.subarray(n);
          return n;
        }
        if (closed) return null;
        await new Promise(resolve => wake.push(resolve));
      }
    },
    write: data => new Promise((resolve, reject) => {
      socket.write(Buffer.from(data), error => (error ? reject(error) : resolve(data.byteLength)));
    }),
    close: () => { try { socket.destroy(); } catch { /* já fechou */ } },
  };
}

export function installDenoShim(env = process.env) {
  if (globalThis.Deno) return globalThis.Deno;
  globalThis.Deno = {
    env: { get: name => env[name], has: name => name in env },
    connectTls: ({ hostname, port }) => new Promise((resolve, reject) => {
      const socket = tls.connect({ host: hostname, port, servername: hostname }, () => resolve(toDenoConn(socket)));
      socket.once('error', reject);
    }),
  };
  return globalThis.Deno;
}

installDenoShim();
