import { createHash } from 'node:crypto';

export const TTL = 900;
export const CLOCK_SKEW_MS = 60000;
export const TOKEN = /^[^\s\x00-\x1f\x7f]{1,8192}(?![\s\S])/;
export const ROOM = /^[A-Z0-9]{12}$(?![\s\S])/;
export const isId = (value) => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$(?![\s\S])/.test(value);
const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const keys = (value, expected) => {
  if (!record(value)) return false;
  const actual = Object.keys(value).sort(), wanted = [...expected].sort();
  return actual.length === wanted.length && actual.every((key, index) => key === wanted[index]);
};
const word = (value) => typeof value === 'string' && /^[a-z][a-z0-9_-]{0,39}$(?![\s\S])/.test(value);
const line = (value, max) => typeof value === 'string' && value.length > 0 && value.length <= max && value.isWellFormed()
  && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value) && value.trim() === value;
const canonical = (value) => Array.isArray(value) ? value.map(canonical) : record(value) ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])])) : value;
export const hash = (value) => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');

export function iso(raw) {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|\+00:00)$(?![\s\S])/.test(raw)) throw new Error('Expected a UTC timestamp.');
  const time = Date.parse(raw);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 19) !== raw.slice(0, 19)) throw new Error('Invalid UTC timestamp.');
  return new Date(time).toISOString();
}



export const LIMITS = Object.freeze({ messages: 32, branchBytes: 1024, counts: 64, maxCount: 1000000000, locales: 3 });
export const CATEGORIES = Object.freeze(['zero', 'one', 'two', 'few', 'many', 'other']);
export const CLDR = Object.freeze({ release: '49', source: 'https://github.com/unicode-org/cldr-json/blob/49.0.0/cldr-json/cldr-core/supplemental/plurals.json',
  sha256: '166cc4c4d7f45a3888c781e4e48974aab40f50bd42e592eacdcc79419f280353' });
export const POLICY = Object.freeze({ name: 'integer-plural-coverage-v1', bounds: LIMITS, cldr: CLDR,
  domain: 'nonnegative integer counts from 0 through 1000000000; cardinal rules for exact locales en, ru, ar only',
  coverage: 'each integer-reachable category needs an explicit branch; other is always required as a format fallback',
  fallback: 'samples may record fallback to other, but fallback never satisfies strict explicit-category coverage',
  warnings: 'defined branches outside the selected integer-reachable categories are advisory, except required other is never warned',
  text: 'branch values are opaque retained strings; no translation, interpolation, ICU parsing, normalization or text-quality assessment',
  excluded: 'fractions, visible decimal operands, negatives, ordinals, ranges, exact-number overrides, locale fallback, runtime Intl and deployment' });
export const POLICY_HASH = hash(POLICY);
const dense = array => Array.isArray(array) && Array.from({ length: array.length }, (_, i) => Object.hasOwn(array, i)).every(Boolean);
const reserved = ['unknown', 'constructor', 'prototype', '__proto__'];
const shortId = value => word(value) && value.length <= 12 && !reserved.includes(value);
const supportedLocale = value => ['en', 'ru', 'ar'].includes(value);
const countValue = value => Number.isSafeInteger(value) && !Object.is(value, -0) && value >= 0 && value <= LIMITS.maxCount;
const branchText = value => typeof value === 'string' && value.isWellFormed() && Buffer.byteLength(value) <= LIMITS.branchBytes && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/u.test(value);
const witnesses = Object.freeze({ en: Object.freeze({ one: 1, other: 0 }), ru: Object.freeze({ one: 1, few: 2, many: 0 }),
  ar: Object.freeze({ zero: 0, one: 1, two: 2, few: 3, many: 11, other: 100 }) });
export function pluralCategory(locale, count) {
  if (!supportedLocale(locale) || !countValue(count)) throw new Error('Choose en, ru or ar and a nonnegative integer count up to 1000000000.');
  if (locale === 'en') return count === 1 ? 'one' : 'other';
  if (locale === 'ru') {
    const lastTwo = count % 100, last = count % 10;
    if (last === 1 && lastTwo !== 11) return 'one';
    if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return 'few';
    return 'many';
  }
  if (count === 0) return 'zero';
  if (count === 1) return 'one';
  if (count === 2) return 'two';
  const lastTwo = count % 100;
  if (lastTwo >= 3 && lastTwo <= 10) return 'few';
  if (lastTwo >= 11 && lastTwo <= 99) return 'many';
  return 'other';
}
const promptFor = input => `${input.title}\n${input.context}\n${input.bundleId}: ${input.messages.length} messages\nIdentify the build's documented cardinal locale.\n${input.locales.map(locale => `${locale.label} (${locale.reference}): ${locale.locale}`).join('\n')}\nUnknown if unverified. Message text stays local.`;
export function validateInput(input) {
  if (!keys(input, ['bundleId', 'title', 'context', 'messages', 'counts', 'locales']) || !word(input.bundleId) || !line(input.title, 40) || !line(input.context, 80)
    || !dense(input.messages) || input.messages.length < 1 || input.messages.length > LIMITS.messages
    || !dense(input.counts) || input.counts.length > LIMITS.counts || !input.counts.every(countValue)
    || !dense(input.locales) || input.locales.length < 1 || input.locales.length > LIMITS.locales) throw new Error('Supply bundle metadata, one to 32 messages, up to 64 integer counts and one to three locale profiles.');
  const messageIds = new Set();
  const messages = input.messages.map(message => {
    if (!keys(message, ['id', 'branches']) || !word(message.id) || messageIds.has(message.id) || !record(message.branches)
      || Object.keys(message.branches).some(category => !CATEGORIES.includes(category) || !branchText(message.branches[category]))) throw new Error('Messages require distinct IDs and bounded text under cardinal category keys only.');
    messageIds.add(message.id);
    return { id: message.id, branches: Object.fromEntries(CATEGORIES.filter(category => Object.hasOwn(message.branches, category)).map(category => [category, message.branches[category]])) };
  });
  const ids = new Set(), labels = new Set(), localesSeen = new Set();
  const locales = input.locales.map(locale => {
    if (!keys(locale, ['id', 'label', 'reference', 'locale']) || !shortId(locale.id) || ids.has(locale.id) || !line(locale.label, 24)
      || locale.label.toLowerCase() === 'unknown' || labels.has(locale.label.toLowerCase()) || !line(locale.reference, 40)
      || !supportedLocale(locale.locale) || localesSeen.has(locale.locale)) throw new Error('Locale profiles require distinct IDs, labels, supported en/ru/ar locales and a reference.');
    ids.add(locale.id); labels.add(locale.label.toLowerCase()); localesSeen.add(locale.locale); return { ...locale };
  });
  const result = { bundleId: input.bundleId, title: input.title, context: input.context, messages, counts: [...input.counts], locales };
  if (Buffer.byteLength(JSON.stringify(result)) > 65536) throw new Error('Plural input exceeds 64 KiB.');
  if (promptFor(result).length > 500) throw new Error('Locale Question exceeds 500 UTF-16 units; shorten metadata or references.');
  return result;
}
export function validateConfig(config) {
  if (!keys(config, ['participant']) || !keys(config.participant, ['id', 'label']) || !isId(config.participant.id) || !line(config.participant.label, 60)) throw new Error('Config requires an exact locale owner UUID and label.');
  return structuredClone(config);
}
export const itemsFor = input => { validateInput(input); return [{ id: 'locale' }]; };
export function requestFor(rawInput, config, itemId, attemptId) {
  const input = validateInput(rawInput); validateConfig(config);
  if (itemId !== 'locale' || !isId(attemptId)) throw new Error('Invalid locale selection or attempt.');
  const key = `plural-${attemptId}`;
  return { prompt: promptFor(input), context: `To ${config.participant.id}`,
    options: [...input.locales.map(locale => ({ value: locale.id, label: locale.label, style: 'default' })), { value: 'unknown', label: 'Unknown', style: 'default' }],
    responder_scope: 'direct', target_user_id: config.participant.id, ttl: TTL, correlation_id: key,
    data: { input_hash: hash(input), messages_hash: hash(input.messages), policy_hash: POLICY_HASH, item_id: itemId, attempt_id: attemptId }, idempotencyKey: key };
}
export function previewInput(rawInput, config) {
  const input = validateInput(rawInput), request = requestFor(input, config, 'locale', '01990000-0000-7000-8000-000000000001');
  const { correlation_id, idempotencyKey, data, ...question } = request;
  return { source: input, sourceHash: hash(input), policy: POLICY, policyHash: POLICY_HASH, question,
    note: 'Attempt UUID, correlation ID and input/messages/policy hashes are added when the session creates its Question.' };
}
export function auditPlural(rawInput, localeId) {
  const input = validateInput(rawInput), profile = input.locales.find(locale => locale.id === localeId);
  if (!profile) throw new Error('Choose a documented locale before auditing.');
  const reachableCategories = CATEGORIES.filter(category => Object.hasOwn(witnesses[profile.locale], category));
  const requiredCategories = CATEGORIES.filter(category => category === 'other' || reachableCategories.includes(category));
  const categoryWitnesses = reachableCategories.map(category => ({ category, count: witnesses[profile.locale][category] }));
  const messages = input.messages.map(message => {
    const suppliedCategories = CATEGORIES.filter(category => Object.hasOwn(message.branches, category));
    const missingCategories = requiredCategories.filter(category => !Object.hasOwn(message.branches, category));
    const unusedCategories = suppliedCategories.filter(category => !requiredCategories.includes(category));
    const samples = input.counts.map(count => {
      const category = pluralCategory(profile.locale, count), explicit = Object.hasOwn(message.branches, category);
      const selectedBranch = explicit ? category : Object.hasOwn(message.branches, 'other') ? 'other' : null;
      return { count, category, selectedBranch, fallback: !explicit && selectedBranch !== null };
    });
    return { id: message.id, status: missingCategories.length ? 'failed' : 'passed', suppliedCategories, missingCategories, unusedCategories,
      otherIsFallbackOnly: !reachableCategories.includes('other'), samples };
  });
  const counts = { messages: messages.length, passed: messages.filter(message => message.status === 'passed').length,
    failed: messages.filter(message => message.status === 'failed').length, missingBranches: messages.reduce((total, message) => total + message.missingCategories.length, 0),
    unusedBranches: messages.reduce((total, message) => total + message.unusedCategories.length, 0), samples: messages.length * input.counts.length,
    fallbackSamples: messages.reduce((total, message) => total + message.samples.filter(sample => sample.fallback).length, 0),
    unresolvedSamples: messages.reduce((total, message) => total + message.samples.filter(sample => sample.selectedBranch === null).length, 0) };
  return { profile, cldr: CLDR, auditStatus: counts.failed ? 'failed' : 'passed', reachableCategories, requiredCategories, categoryWitnesses, messages, counts,
    sourceHash: hash(input), messagesHash: hash(input.messages), policyHash: POLICY_HASH, sourceChanged: false, externalActionsPerformed: false };
}
export function pluralPlan(rawInput, choice) {
  const input = validateInput(rawInput);
  if (choice !== null && choice !== 'unknown' && !input.locales.some(locale => locale.id === choice)) throw new Error('Supply a documented locale, Unknown or a missing selection.');
  const analysis = choice === null || choice === 'unknown' ? null : auditPlural(input, choice);
  return { status: choice === null ? 'incomplete' : choice === 'unknown' ? 'unknown' : analysis.auditStatus === 'passed' ? 'complete' : 'failed', analysis };
}

export function validateState(state, rawInput) {
  const input = validateInput(rawInput);
  if (!keys(state, ['version', 'inputHash', 'config', 'room', 'credentialHash', 'startedAt', 'attempts']) || state.version !== 1
    || state.inputHash !== hash(input) || typeof state.room !== 'string' || !ROOM.test(state.room)
    || typeof state.credentialHash !== 'string' || !/^[0-9a-f]{64}$(?![\s\S])/.test(state.credentialHash)
    || !Array.isArray(state.attempts) || state.attempts.length > itemsFor(input).length || iso(state.startedAt) !== state.startedAt) throw new Error('Invalid state or changed plural input. Restore the original input and configuration.');
  validateConfig(state.config);
  const items = itemsFor(input), ids = new Set(), questionIds = new Set(); let previous = state.startedAt, askerId;
  for (const [index, attempt] of state.attempts.entries()) {
    if (!keys(attempt, ['id', 'itemId', 'createdAt', 'request', 'questionId', 'status', 'observation']) || !isId(attempt.id) || ids.has(attempt.id)
      || attempt.itemId !== items[index].id || iso(attempt.createdAt) !== attempt.createdAt || attempt.createdAt < previous
      || hash(attempt.request) !== hash(requestFor(input, state.config, attempt.itemId, attempt.id))
      || !['creating', 'pending', 'answered', 'expired', 'cancelled', 'invalid_answer'].includes(attempt.status)) throw new Error('Invalid saved locale selection or order.');
    ids.add(attempt.id); previous = attempt.createdAt;
    if (attempt.status === 'creating') {
      if (attempt.questionId !== null || attempt.observation !== null) throw new Error('Invalid uncertain creation state.');
    } else {
      if (!isId(attempt.questionId) || questionIds.has(attempt.questionId)) throw new Error('Invalid or repeated Question ID.');
      questionIds.add(attempt.questionId); validateObservation(attempt.observation, attempt.status, attempt.request);
      if (attempt.observation.checkedAt < attempt.createdAt) throw new Error('Observation predates its saved creation intent.');
      previous = attempt.observation.checkedAt;
      if (Date.parse(attempt.observation.createdAt) < Date.parse(attempt.createdAt) - CLOCK_SKEW_MS) throw new Error('Question predates its saved creation intent.');
      if (askerId !== undefined && attempt.observation.askerId !== askerId) throw new Error('Questions belong to different asking registrations.');
      askerId = attempt.observation.askerId;
    }
    if (['creating', 'pending'].includes(attempt.status) && index !== state.attempts.length - 1) throw new Error('Only the last confirmation may have an active Question.');
  }
  return state;
}




export function report(state, rawInput) {
  const input = validateInput(rawInput); validateState(state, input);
  const attempt = state.attempts[0], answer = attempt?.observation?.answer;
  const answers = [{ itemId: 'locale', status: attempt?.status === 'creating' ? 'create_unknown' : attempt?.status ?? 'unasked',
    choice: answer?.value ?? null, label: answer?.label ?? null, questionId: attempt?.questionId ?? null, attemptId: attempt?.id ?? null,
    responderId: answer?.responderId ?? null, answeredAt: answer?.answeredAt ?? null, askerId: attempt?.observation?.askerId ?? null, observedAt: attempt?.observation?.checkedAt ?? null }];
  const calculation = pluralPlan(input, answers[0].choice);
  const status = ['create_unknown', 'pending'].includes(answers[0].status) ? answers[0].status : answers[0].status === 'unasked' ? 'ready' : calculation.status;
  return { version: 1, bundleId: input.bundleId, sourceHash: hash(input), source: input, policy: POLICY, policyHash: POLICY_HASH,
    participant: state.config.participant, room: state.room, configHash: hash(state.config), answers, ...calculation, status };
}

function validateObservation(observation, status, request) {
  if (!keys(observation, ['createdAt', 'expiresAt', 'checkedAt', 'askerId', 'resolvedAt', 'answer']) || !isId(observation.askerId)) throw new Error('Invalid saved observation.');
  for (const key of ['createdAt', 'expiresAt', 'checkedAt']) if (iso(observation[key]) !== observation[key]) throw new Error('Invalid saved timestamp.');
  const duration = Date.parse(observation.expiresAt) - Date.parse(observation.createdAt);
  if (duration < TTL * 1000 - 1000 || duration > TTL * 1000 + 1000) throw new Error('Question lifetime differs from the saved request.');
  const latest = Date.parse(observation.checkedAt) + CLOCK_SKEW_MS;
  if (Date.parse(observation.createdAt) > latest) throw new Error('Question creation is implausibly in the future. Check the local clock.');
  if (status === 'pending') {
    if (observation.resolvedAt !== null) throw new Error('Pending Question has a resolution timestamp.');
  } else if (iso(observation.resolvedAt) !== observation.resolvedAt || observation.resolvedAt < observation.createdAt
    || Date.parse(observation.resolvedAt) > latest
    || (status === 'expired' ? observation.resolvedAt < observation.expiresAt : observation.resolvedAt > observation.expiresAt)) throw new Error('Invalid Question resolution time.');
  if (status === 'answered') {
    const answer = observation.answer;
    if (!keys(answer, ['value', 'label', 'responderId', 'answeredAt']) || answer.responderId !== request.target_user_id
      || !request.options.some((option) => option.value === answer.value && option.label === answer.label)
      || iso(answer.answeredAt) !== answer.answeredAt || answer.answeredAt !== observation.resolvedAt
      || answer.answeredAt < observation.createdAt || answer.answeredAt > observation.expiresAt) throw new Error('Invalid saved locale selection evidence.');
  } else if (observation.answer !== null) throw new Error('Unanswered locale selections must not contain locale selection evidence.');
}

export function observeQuestion(q, request, questionId, room, checkedAt) {
  if (!isId(questionId) || q?.id !== questionId || q.kind !== 'question' || (q.is_handoff !== undefined && q.is_handoff !== false)
    || q.asker?.type !== 'agent' || !isId(q.asker?.id) || q.prompt !== request.prompt || q.context !== request.context
    || q.responder_scope !== 'direct' || q.target_user_id !== request.target_user_id || q.resolution_policy !== 'first'
    || (q.results !== undefined && q.results !== null) || q.text_input !== null || q.correlation_id !== request.correlation_id || q.reply_to !== null || hash(q.data) !== hash(request.data)
    || (q.room_code ?? q.room?.code) !== room || q.room_code !== undefined && q.room_code !== room
    || q.room !== undefined && q.room?.code !== room || !['pending', 'answered', 'expired', 'cancelled'].includes(q.state)
    || !Array.isArray(q.options) || q.options.length !== request.options.length
    || Array.from(q.options).some((option, index) => option?.value !== request.options[index].value || option?.label !== request.options[index].label
      || (option?.primary !== undefined && option.primary !== false) || (option?.destructive !== undefined && option.destructive !== false))) throw new Error('Question does not match the saved configuration, room, or reviewer.');
  const observation = { createdAt: iso(q.created_at), expiresAt: iso(q.expires_at), checkedAt: iso(checkedAt), askerId: q.asker.id,
    resolvedAt: q.resolved_at === null ? null : iso(q.resolved_at), answer: null };
  let status = q.state === 'answered' ? 'invalid_answer' : q.state;
  if (q.state !== 'answered' && q.answer !== null) throw new Error('Unresolved Question includes an unexpected answer.');
  if (q.state === 'answered') {
    const answer = q.answer;
    try {
      if (!answer || answer.text !== null || answer.responder?.id !== request.target_user_id
        || !request.options.some((option) => option.value === answer.value && option.label === answer.label)) throw new Error('Invalid answer.');
      observation.answer = { value: answer.value, label: answer.label, responderId: answer.responder.id, answeredAt: iso(answer.answered_at) };
      validateObservation(observation, 'answered', request); status = 'answered';
    } catch { observation.answer = null; }
  }
  validateObservation(observation, status, request);
  return { status, observation };
}

export function assertParticipantRoom(rooms, room, participantId) {
  if (!Array.isArray(rooms) || rooms.length > 1000) throw new Error('Invalid room inventory.');
  const matches = rooms.filter((item) => item?.invite_code === room), selected = matches[0];
  if (matches.length !== 1 || selected.type !== 'standard' || selected.is_public !== false || !Array.isArray(selected.members)
    || selected.members.length > 1000 || !selected.members.some((member) => member?.user_id === participantId)) throw new Error('Use a granted standard private room containing the named participant.');
}
