import { checkFunnel } from '../src/compare.ts';
import example from '../src/team-signups.json';

const byId = id => document.getElementById(id);
const choices = document.querySelectorAll('[data-mode]');
function select(mode) {
  const candidate = mode === 'fixed' ? example.baseline :
    mode === 'renamed' ? example.candidate : example.candidate.slice(0, 1);
  const { status, issue } = checkFunnel({ ...example, candidate, candidateComplete: mode !== 'partial' });
  document.querySelector('.lab').dataset.status = status;
  for (const choice of choices) choice.setAttribute('aria-pressed', String(choice.dataset.mode === mode));
  const messages = {
    missing_event: 'The UI succeeded, but signup_completed never arrived in the captured run.',
    missing_property: 'The event lost plan. The same value appeared under tier.',
    incomplete_trace: 'Capture stopped early. Repeat the run and wait for the final event batch.',
  };
  byId('actual').textContent = {
    fixed: 'plan = "team"', renamed: 'tier = "team"', missing: 'No event', partial: 'Unknown',
  }[mode];
  byId('verdict').textContent = status === 'regression' ? 'Regression at step ' + issue.step :
    status === 'pass' ? 'Pass · both steps match' : 'Inconclusive';
  byId('why').textContent = issue ? messages[issue.reason] : 'The completion event now includes the plan the funnel requires.';
  byId('icon').setAttribute('d', {
    pass: 'm397 45 5 5 9-10', regression: 'm398 39 12 12m0-12-12 12', inconclusive: 'M397 45h14',
  }[status]);
}
for (const button of choices) button.addEventListener('click', () => select(button.dataset.mode));
select('renamed');
byId('copy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(byId('cmd').textContent);
    byId('notice').textContent = 'Copied. Paste into a terminal to run the demo.';
  } catch {
    const range = document.createRange();
    range.selectNodeContents(byId('cmd'));
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    byId('notice').textContent = 'Command selected. Press Ctrl+C or ⌘C to copy.';
  }
});
