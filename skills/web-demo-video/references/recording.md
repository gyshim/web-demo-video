# Recording and finalization

## Run the standard recorder

Use the same preset for new recordings. The browser capture contains the app viewport, the white cursor and its click ring, and burned-in captions. The runner produces a chaptered, silent 1920×1080 H.264 MP4 at 30 fps, with a 4:2:0 pixel format and fast-start indexing. Prepare the URL and scene actions in a small JavaScript module. Let the runner handle capture, timing, assembly and encoding.

~~~js
export default {
  url: 'http://localhost:3000/',
  title: 'Compare results',
  async record({ page, caption, click, hold }) {
    await caption('Compare current and projected results.');
    await hold(500);
    await click(page.getByRole('button', { name: 'Compare' }));
    await page.getByRole('heading', { name: 'Comparison' }).waitFor();
    await hold(1300);
  },
};
~~~

~~~sh
node scripts/record-demo.mjs /project/plan.mjs /project/output/demo.mp4 --captions /project/output/demo.captions.json
~~~

Use Node.js 18 or later, FFmpeg with libx264, and Playwright with Chromium. The CLI resolves Playwright from the plan folder by default. Pass `--playwright` for an existing package directory, `--browser-executable` for an existing compatible Chromium binary, or `--ffmpeg` for an encoder outside PATH. Omit `--captions` when the only deliverable is the MP4. Supply the JSON to the checklist generator when building a review page.

- The optional `prepare(page)` function performs off-camera setup after the URL loads. Set `start: { x, y }` to place the initial cursor near the first control. The plan title names the opening chapter. Call `chapter(title)` where a new workflow begins.
- Use `click(locator)` on visible controls, `moveTo({ x, y })` for hover and real chart tooltips, and `scroll(pixels)` after moving the cursor over the intended scroll area. Use `type(locator, text)` for visible typing. This helper replaces the field's current value. Confirm that the intended UI result has loaded before moving on.
- Set `caption(text)` for each new cue and `caption('')` to clear it. Use `caption(text, { bottom: '12vh' })` to lift the box when it would cover the subject. Call `raise()` after a native dialog opens if it covers the overlay. After a full page navigation, call `restoreOverlay()` to resume with the same cursor position and caption.
- For a different recorder or session, reuse the [capture overlay module](../scripts/capture-overlay.mjs), [CSS](../assets/capture-overlay.css) and [bundled font](../assets/fonts/PretendardVariable.woff2) to preserve the preset.

## Standard style and shooting

- Use white Pretendard Bold in one or two lines, centered near the bottom in a rounded black box with 73% opacity and width fitted to the text. At 1920×1080 use 36 px type, 12 px vertical padding, 23 px horizontal padding, and a 44 px bottom gap by default. Lift the cue when a prompt, legend or result would be covered.
- Use the white arrow with its dark outline and the click ring centered on the actual click. Keep the pointer visible from the first frame. Move directly from the last action to the next with a timed ease, settle briefly, then click at that point. A batch of unpaced mouse events can appear as a jump. Show menu clicks and scrolls on camera when they explain the transition.
- Caption the function once, then let the interaction show it. Hold a newly opened screen, chart value or result long enough to recognize it. Keep routine input short and legible. Verify the actual on-screen state after controls, including chart tooltip contents and any specific values the brief asks to show.

## Finalize

- Check a short encoded sample before a long capture. Watch a normal interaction and a dense view or modal where relevant. Verify the arrow remains visible and the caption is readable in the resulting file. If the recorder stalls, reduce load and re-record the affected footage.
- Embed observed boundaries in the delivered MP4 and build the review page from that file. Time ranges include the start and exclude the end. Recalculate boundaries and caption cues after a cut.
- Watch the final video around each splice and revised action. Align the route, selection, scroll position, modal, cue and pointer across continuous cuts. Watch for brief returns to the previous UI and overlays that reappear. Check complete decode, dimensions, audio and chapter count, and test playback in the destination presentation when requested.
