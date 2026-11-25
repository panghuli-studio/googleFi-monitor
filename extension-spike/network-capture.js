export async function captureFiResponse(request, storage) {
  const url = new URL(request.request.url);
  if (url.origin !== "https://fi.google.com" || url.pathname !== "/_/data/batchexecute" || url.searchParams.get("source-path") !== "/account") return;
  const rpcIds = url.searchParams.get("rpcids");
  const body = await new Promise((resolve) => request.getContent((content, encoding) => resolve({ content, encoding })));
  await storage.set({ [`fiResponse:${rpcIds}`]: { rpcIds, status: request.response.status, capturedAt: Date.now(), ...body } });
}
