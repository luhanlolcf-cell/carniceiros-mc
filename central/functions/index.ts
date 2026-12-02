import { createDatabaseClient, createSiteContext, requireUser, errorResponse, BackendError } from './_qoder/backend.mjs';
import { createStorageClient } from './_qoder/storage.mjs';
import { application } from './routes.mjs';
import { createClubAI } from './ai.mjs';
import { createResendTransport, createSmtpTransport } from './email.mjs';

const db = createDatabaseClient();
const ai = createClubAI({ db, BackendError, origin: 'https://api.qoder.com', getToken: () => Deno.env.get('QODER_PAT') });
const smtp = createSmtpTransport({ getUser: () => Deno.env.get('GMAIL_USER'), getPass: () => Deno.env.get('GMAIL_APP_PASSWORD'), getDisplayName: () => 'Carniceiros MC' });
const resend = createResendTransport({ getToken: () => Deno.env.get('RESEND_API_KEY'), getFrom: () => Deno.env.get('EMAIL_FROM') });
const email = {
  configured: () => smtp.configured() || resend.configured(),
  send: (messages) => (smtp.configured() ? smtp.send(messages) : resend.send(messages)),
};
const handle = application({ db, storage: createStorageClient(), ai, email, requireUser, BackendError });
Deno.serve(async request => {
  let context;
  try { context = createSiteContext(request, { forwardApplicationCredentials: true }); return await handle(context); }
  catch (error) { return errorResponse(error, context?.requestId); }
});