# Try FunnelLint on one journey

Use a test application, a synthetic account, and one ordered PostHog funnel.
The goal is to find out whether a check catches a tracking mistake that an
ordinary browser assertion misses.

## 1. Verify the example

Open the [interactive check](https://vignesh-chaturvedi.github.io/funnellint/).
Select **Renamed**, **Partial** and **Fixed**. Which result would you expect
in each case? The example runs in the browser with no secrets or telemetry.

Run the [packaged signup](../examples/signup/README.md) for a local HTTP example
or follow the [setup guide](setup.md) to use the CLI or MCP.

## 2. Test your own build

Pick a short flow you can complete in both builds. Start with a test project
and an ordered funnel with an exact property filter. Save a local snapshot
using the [read-only importer](../README.md#read-from-a-project). Keep it
out of Git. Choose a baseline and an identical candidate first.

Use [the Playwright helper](../README.md#check-your-own-playwright-journey)
to run the flow and assert that the app succeeds. Mock the ingestion endpoint.
Confirm the final batch arrives and include the filter keys in the allowlist.

| Trial | Expected result |
| --- | --- |
| Identical builds with complete evidence | Pass |
| Remove a required event after the first step | Regression at the missing step |
| Restore that event but rename a required property | Regression at the filtered step |
| Mark the capture incomplete | Inconclusive |
| Restore the property and confirm capture | Pass |

If the first result is inconclusive, check the baseline, endpoint and captured
properties before interpreting the candidate. Run the Action in warning mode
until you know the capture includes every source you need.

## 3. Report what happened

[Share a pilot result](https://github.com/vignesh-chaturvedi/funnellint/issues/new?template=pilot.yml)
with the setup path, time to the first useful result, the hardest step and
whether you would keep this check. An issue is public. Share only a small
synthetic example. Leave out names, screenshots with secrets, account URLs,
raw capture bodies and customer data.

A useful follow-up is a second run after a real code change. If you find a
mismatch, explain which UI assertion passed and what the saved funnel needed.
