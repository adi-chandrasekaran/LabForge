import { expect, test } from '@playwright/test'

test('PR 2 workflow library demo persists add, edit, and branch actions', async ({ page }) => {
  const stamp = Date.now()
  const stepName = `PR2 Demo Step ${stamp}`
  const editedStepName = `${stepName} Edited`
  const branchLabel = `PR2 Branch ${stamp}`

  const openBatch = async () => {
    await page.getByTestId('workflow-type-project-anc2').click()
    await page.getByTestId('workflow-batch-workflow-anc2-batch-1').click()
  }

  await page.goto('/workflow')
  await openBatch()
  const anchor = page.getByTestId('workflow-step-b1-05')
  await anchor.hover()
  await anchor.locator('..').getByTitle('Add step', { exact: true }).click()
  await page.getByTestId('step-label-input').fill(stepName)
  await page.getByRole('button', { name: 'Insert step' }).click()

  const inserted = page.locator('[data-testid^="workflow-step-"]').filter({ hasText: stepName })
  await inserted.hover()
  await inserted.getByTitle('Edit step').click()
  await page.getByLabel('Edit step name').fill(editedStepName)
  await page.getByRole('button', { name: 'Save step' }).click()

  const edited = page.locator('[data-testid^="workflow-step-"]').filter({ hasText: editedStepName })
  await edited.hover()
  await edited.locator('..').getByTitle('Diverge branch').click()
  await page.getByTestId('branch-source').selectOption('manual')
  await page.getByPlaceholder('Troubleshooting branch').fill(branchLabel)
  await page.getByRole('button', { name: 'Create branch' }).click()
  const branch = page.getByText('Branch: ' + branchLabel, { exact: true })
  await expect(branch).toBeVisible()

  await page.reload()
  await openBatch()
  await edited.click()
  await expect(branch).toBeVisible()
})
