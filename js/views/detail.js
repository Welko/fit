import { esc } from '../dom.js';
import { icon } from '../icons.js';
import { fmtDay, fmtSeconds, fmtTime, fmtValue } from '../format.js';
import { monthKey } from '../dates.js';
import { state, currentTraining, exerciseById, keyOf, planById, trainingByKey } from '../data/state.js';
import { archiveTraining, filledRows, loggedSets, resumeTraining, setNumbers } from '../data/trainings.js';
import { setsByCategory } from '../stats.js';
import { categoryChip, countChips, thumb, topBar } from '../ui/parts.js';
import { confirmDialog } from '../ui/dialog.js';
import { backTo, go } from '../router.js';

const quote = note => (note ? `<div class="small mute quote">“${esc(note)}”</div>` : '');

function breakLine(item) {
  const length = item.breakSeconds === null ? 'running' : `${Math.round(item.breakSeconds / 60)} min`;
  return `<div class="detail-ex brk-line mute small">${icon('pause', 14)} Break · ${length}${item.note ? ` · “${esc(item.note)}”` : ''}</div>`;
}

function exerciseBlock(item) {
  const exercise = exerciseById(item.exerciseId);
  const unit = exercise.measure === 'time' ? '' : 'reps'; // times read "1m30s" on their own
  const logged = loggedSets(item);
  const rows = filledRows(item);
  const numbers = setNumbers(rows);
  // A break between sets has no number; its text starts where the widest value starts
  // (an invisible copy of that value sets its place).
  const widest = logged.map(set => fmtValue(set.value, exercise.measure)).reduce((a, b) => (b.length > a.length ? b : a), '');
  const sets = rows.map((set, i) => (set.isBreak
    ? `<div class="rest-l"><span></span><b class="d"><i>${esc(widest)}</i><span>${fmtSeconds(set.value)} rest</span></b><span class="f"></span></div>`
    : `<div>
      <span class="mute">${numbers[i] ?? ''}</span>
      <b>${fmtValue(set.value, exercise.measure)}</b><span class="mute">${unit}</span>
      <b>${set.weight ?? ''}</b><span class="mute">${set.weight === null ? '' : 'kg'}</span>
    </div>`));
  const times = item.start === null ? ''
    : `<span class="small mute">${fmtTime(item.start)}${item.end === null ? '' : ` – ${fmtTime(item.end)} · ${Math.round((item.end - item.start) / 6e4)} min`}</span>`;
  return `<div class="detail-ex">
    <div class="head">${thumb(exercise)}<div class="meta"><div class="name">${esc(exercise.name)}</div>${categoryChip(exercise.categoryId)}</div>${times}</div>
    <div class="sl">${sets.join('')}</div>
    ${quote(item.note)}
  </div>`;
}

function actionsRow(training) {
  const isLatest = state.trainings[0] === training;
  const canResume = isLatest && training.end !== null;
  const blocked = canResume && currentTraining();
  const edit = training.end === null ? '#/training' : `#/training/${keyOf(training)}`;
  return `<div class="detail-actions">
    ${canResume ? `<button class="btn ink" data-act="resume" data-id="${keyOf(training)}" ${blocked ? 'disabled' : ''}>Resume</button>` : ''}
    <a class="btn" href="${edit}">Edit</a>
    <button class="btn" data-act="archive" data-id="${keyOf(training)}">Archive</button>
    ${blocked ? '<span class="small mute">Finish the current training to resume this one</span>' : ''}
  </div>`;
}

export function render(param) {
  const training = trainingByKey(param);
  if (!training) return `${topBar('Training', backTo('#/'))}<p class="mute">This training is not available.</p>`;

  const minutes = training.end && Math.round((training.end - training.start) / 6e4);
  const times = training.end ? `${fmtTime(training.start)} – ${fmtTime(training.end)} · ${minutes} min` : `${fmtTime(training.start)} – in progress`;
  const body = training.items.map(item => (item.kind === 'break' ? breakLine(item) : exerciseBlock(item)));

  return `${topBar(fmtDay(training.start), backTo(`#/history/${monthKey(new Date(training.start))}`))}
    <div class="dhead">
      <div class="mute small">${times}${planById(training.planId) ? ` · ${esc(planById(training.planId).name)}` : ''}</div>
      ${countChips(setsByCategory([training]))}
      ${quote(training.note)}
    </div>
    ${body.join('')}
    ${actionsRow(training)}`;
}

export const actions = {
  async resume(el) {
    resumeTraining(trainingByKey(el.dataset.id));
    go('#/training');
  },
  async archive(el) {
    const ok = await confirmDialog({
      title: 'Archive this training?',
      text: 'It will be hidden from the app. Only the database admin can delete it.',
      ok: 'Archive',
    });
    if (!ok) return;
    archiveTraining(trainingByKey(el.dataset.id));
    go('#/history');
  },
};
