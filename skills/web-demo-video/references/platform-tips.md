# Service-specific recording

## External notifications

When demonstrating notification delivery, pair the authorized sender view with the corresponding notification in the actual recipient application. Use matching recipient or group, subject and message details to verify the connection. Show the recipient view long enough for the notification to be read. Use a gentle zoom if needed.

Use only authorized views and actions. A recording request alone gives no permission to send a message. When delivery cannot be confirmed, show the verified sender-side state and identify what could not be shown. Do not present an unrelated or simulated receipt as a successful delivery.

## Sign-in before capture

Have the user authenticate directly in the dedicated recording session. Keep passwords, codes, account selection, consent prompts and redirects off camera. Reuse that same page for recording. Keep authentication material out of plans, logs and deliverables.

For the standard runner define `waitForLogin(page)` on the plan only when manual authentication is needed. It opens a visible browser and runs this hook after navigation, before preparation, overlay creation and screencasting. Wait for a stable post-login marker specific to the intended app, replacing the example below with an actual locator.

~~~js
async waitForLogin(page) {
  await page.getByRole('heading', { name: '매출 현황', exact: true })
    .waitFor({ state: 'visible', timeout: 300000 });
}
~~~

Ensure the marker is in the recording tab after redirects and any separate authentication window has closed. If the session expires mid-take, stop the take, omit the authentication frames, and resume with the user-authenticated view restored. The runner closes its temporary browser at the end of the run.
