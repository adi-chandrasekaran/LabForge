import { expect, test } from '@playwright/test'

const PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNgYGD4DwABBAEAX8ICnQAAAABJRU5ErkJggg==',
  'base64',
)

test('a running notebook serves multipart workflow attachments and removes them', async ({ request }) => {
  const port = process.env.PLAYWRIGHT_BACKEND_PORT ?? '8017'
  const api = `http://127.0.0.1:${port}/api/v1`
  const endpoint = `${api}/workflows/workflow-anc2-batch-1/steps/b1-08/attachments`
  const upload = await request.post(endpoint, {
    multipart: { file: { name: 'smoke.png', mimeType: 'image/png', buffer: PNG_BUFFER } },
  })
  expect(upload.status()).toBe(201)
  const attachment = await upload.json()
  const resource = `${api}/attachments/${attachment.id}`
  expect(await (await request.get(`${resource}/content`)).body()).toEqual(PNG_BUFFER)
  expect(await (await request.get(endpoint)).json()).toContainEqual(expect.objectContaining({ id: attachment.id }))
  expect((await request.delete(resource)).status()).toBe(204)
  expect(await (await request.get(endpoint)).json()).not.toContainEqual(expect.objectContaining({ id: attachment.id }))
})
