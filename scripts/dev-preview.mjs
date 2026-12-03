import { startKeelMicrokernel } from '../sidecars/keel/main.mjs';

const port = Number(process.env.PORT || 4192);
const inst = await startKeelMicrokernel({
  port,
  authToken: 'preview-local-token',
  enableCdpLoop: false
});

console.log(`[agy-keel preview] Aux panel: ${inst.baseUrl}/?token=${inst.authToken}`);
console.log(`[agy-keel preview] Settings : ${inst.baseUrl}/settings?token=${inst.authToken}`);

process.on('SIGINT', async () => {
  await inst.close();
  process.exit(0);
});
