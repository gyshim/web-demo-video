# Continuous walkthroughs

## Plan the join before recording

Prefer a continuous interaction for connected actions. For separate takes, remember the outgoing route, selected tab and filters, open dialogs, scroll offsets, pointer coordinates, zoom and visible caption. Recreate that state off camera in `prepare(page)`. Set the next plan's `start` to the outgoing `api.pointer`, using the same viewport. Match the first visible frame, then move to the next real control. Avoid cutting across a click ring, an unfinished scroll or a zoom.

Check joins both at normal speed and frame by frame. Match the outgoing and incoming cursor and page state. Re-record the short bridge if a jump, flicker or flash of a previous view remains.

## Show the interaction at a readable pace

- Wait for the actual result, such as the selected row's updated values. Trim idle time and redundant spinner frames while preserving the action, enough feedback to follow it, and a readable hold on the result. Keep the initial beat between a query and its answer when it clarifies the change.
- Type search text, dates and contact details progressively. Use `type` on text inputs. For segmented or native date controls, focus the correct field, enter each segment with real keys in its displayed order and verify the resulting date. Never record credentials. Avoid instant fills and clipboard pastes for on-camera examples.
- For wide tables, put the cursor over the intended pane, scroll horizontally to the relevant columns, and pause. For long detail views, scroll vertically to the relevant sections. Keep enough of the row and column context visible to interpret the value. Avoid touring unrelated areas.
- When small type or a key result is difficult to read at presentation size, ease in on the result, hold while it can be read and ease back to the original framing. Keep the caption clear of the focal point. Let the view settle before resuming input.

See [recorder controls and final checks](recording.md) for the helpers used in these steps.
