import { expect, test } from '@playwright/test'

test('a running notebook persists experiment step updates through its API', async ({ request }) => {
  const port = process.env.PLAYWRIGHT_BACKEND_PORT ?? '8017'
  const api = `http://127.0.0.1:${port}/api/v1`
  const note = `Browser smoke note ${Date.now()}`
  const created = await request.post(`${api}/experiments/instantiate`, {
    data: {
      project_id: 'project-anc2',
      title: 'Browser smoke experiment',
      experiment_date: new Date().toISOString().slice(0, 10),
      workflow_ids: ['workflow-anc2-batch-1'],
    },
  })
  expect(created.status()).toBe(201)
  const experiment = await created.json()
  const run = experiment.workflow_runs[0]
  const dialysis = run.step_runs.find((step: { label: string }) => step.label === 'Dialysis')
  const resource = `${api}/experiments/${experiment.id}`
  const updated = await request.patch(`${resource}/workflow-runs/${run.id}/steps/${dialysis.id}`, {
    data: { ...dialysis, status: 'complete', notes: note },
  })
  expect(updated.ok()).toBeTruthy()
  const reloaded = await (await request.get(resource)).json()
  expect(reloaded.workflow_runs[0].step_runs).toContainEqual(expect.objectContaining({
    id: dialysis.id, status: 'complete', notes: note,
  }))
  expect((await request.delete(resource)).status()).toBe(204)
})
