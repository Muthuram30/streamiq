import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { makeTestBucket } from './test-bucket.mjs';
import app from './dist/server/index.js';
const BUCKET = makeTestBucket();
const portIndex = process.argv.indexOf('--port');
const hostIndex = process.argv.indexOf('--host');
const port =
  portIndex < 0
    ? Number(process.env.PORT ?? 3000)
    : Number(process.argv[portIndex + 1]);
const host = hostIndex < 0 ? '127.0.0.1' : process.argv[hostIndex + 1];
createServer(async (input, output) => {
  const headers = new Headers(input.headers);
  const origin =
    'http://' + (headers.get('x-forwarded-host') || headers.get('host'));
  headers.delete('oai-authenticated-user-id');
  headers.delete('oai-authenticated-user-email');
  const env = { BUCKET };
  if (process.env.STREAMIQ_PREVIEW_ACCOUNT === '1') {
    env.TRUST_SITES_IDENTITY = 'true';
    headers.set('oai-authenticated-user-id', 'local-preview');
  }
  const body = ['GET', 'HEAD'].includes(input.method)
    ? undefined
    : Readable.toWeb(input);
  const response = await app.fetch(
    new Request(origin + input.url, {
      method: input.method,
      headers,
      body,
      duplex: 'half',
    }),
    env,
  );
  output.writeHead(response.status, Object.fromEntries(response.headers));
  if (response.body) Readable.fromWeb(response.body).pipe(output);
  else output.end();
}).listen(port, host);
