// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import SubmitUpdatePage from '../src/pages/SubmitUpdatePage';

let user;
vi.mock('../src/context/AuthContext', () => ({ useAuth: () => ({ user }) }));

const record = (extra = {}) => ({
  id: 'u1',
  internName: 'Aarav Patel',
  status: 'In Progress',
  didToday: 'saved work',
  planTomorrow: 'saved plan',
  blockers: '',
  permissions: { canEdit: true, lockReason: null },
  ...extra,
});

let calls;
let replies;
const reply = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
const writes = () => calls.filter((c) => c.method !== 'GET');

beforeEach(() => {
  user = { id: 'a', name: 'Aarav Patel' };
  calls = [];
  replies = [];
  vi.stubGlobal('localStorage', { getItem: () => 'token', setItem() { }, removeItem() { } });
  vi.stubGlobal('fetch', async (url, options = {}) => {
    calls.push({ url, method: options.method || 'GET', body: options.body && JSON.parse(options.body) });
    return replies.shift();
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const page = () => <MemoryRouter><SubmitUpdatePage /></MemoryRouter>;
const field = (label) => screen.getByLabelText(new RegExp(label));
const type = (label, value) => fireEvent.change(field(label), { target: { value } });
const button = (name) => screen.getByRole('button', { name });
const ready = (name = 'Submit Update') => waitFor(() => button(name));
const fill = (text = 'typed work') => {
  type('did you do today', text);
  type('plan for tomorrow', 'typed plan');
};

test("today's update loads for editing and saving PATCHes the same record", async () => {
  replies.push(reply({ update: record() }));
  render(page());
  await ready('Save changes');
  expect(field('did you do today').value).toBe('saved work');
  replies.push(reply({ update: record({ didToday: 'edited' }) }));
  type('did you do today', 'edited');
  fireEvent.click(button('Save changes'));
  await screen.findByText(/Update saved for/);
  expect(writes()).toHaveLength(1);
  expect(writes()[0]).toMatchObject({ method: 'PATCH', url: '/api/updates/u1' });
  expect(writes()[0].body).not.toHaveProperty('userId');
});

test('after the first submission the form edits instead of creating again', async () => {
  replies.push(reply({ update: null }), reply({ update: record() }, 201), reply({ update: record() }));
  render(page());
  await ready();
  fill();
  fireEvent.click(button('Submit Update'));
  await ready('Save changes');
  fireEvent.click(button('Save changes'));
  await waitFor(() => expect(writes().map((c) => c.method)).toEqual(['POST', 'PATCH']));
});

test('a duplicate from elsewhere loads the existing update and keeps the typed text available', async () => {
  replies.push(reply({ update: null }));
  render(page());
  await ready();
  fill();
  replies.push(reply({ error: 'Already submitted.', code: 'UPDATE_EXISTS', update: record() }, 409));
  fireEvent.click(button('Submit Update'));
  await ready('Save changes');
  expect(field('did you do today').value).toBe('saved work');
  fireEvent.click(button('Use what I typed'));
  expect(field('did you do today').value).toBe('typed work');
});

test('a double submit sends one request', async () => {
  replies.push(reply({ update: null }), reply({ update: record() }, 201));
  render(page());
  await ready();
  fill();
  const form = field('did you do today').closest('form');
  fireEvent.submit(form);
  fireEvent.submit(form);
  await ready('Save changes');
  expect(writes()).toHaveLength(1);
});

test('a failed submission displays an error and does not show success', async () => {
  replies.push(reply({ update: null }));
  render(page());

  await ready();
  fill();

  replies.push(reply({ error: 'Server error. Please try again.' }, 500));

  fireEvent.click(button('Submit Update'));

  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toContain('Server error. Please try again.');

  expect(screen.queryByText(/Update saved for/)).toBeNull();
  expect(writes()).toHaveLength(1);
});

test('a failed submission displays an error and does not show success', async () => {
  replies.push(reply({ update: null }));
  render(page());

  await ready();
  fill();

  replies.push(reply({ error: 'Server error. Please try again.' }, 500));

  fireEvent.click(button('Submit Update'));

  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toContain('Server error. Please try again.');

  expect(screen.queryByText(/Update saved for/)).toBeNull();
  expect(writes()).toHaveLength(1);
});


test('when the day has changed, the typed text can be submitted as a new update', async () => {
  replies.push(reply({ update: record() }));
  render(page());
  await ready('Save changes');
  replies.push(reply({ error: 'Window closed.', code: 'EDIT_WINDOW_CLOSED' }, 403), reply({ update: null }));
  type('did you do today', 'new day work');
  fireEvent.click(button('Save changes'));
  await ready();
  expect(field('did you do today').value).toBe('new day work');
  replies.push(reply({ update: record({ id: 'u2' }) }, 201));
  fireEvent.click(button('Submit Update'));
  await waitFor(() => expect(writes().at(-1)).toMatchObject({ method: 'POST', url: '/api/updates' }));
});

test('a locked update is read-only', async () => {
  replies.push(reply({ update: record({ permissions: { canEdit: false, lockReason: 'A mentor has commented.' } }) }));
  render(page());
  await screen.findByText('A mentor has commented.');
  expect(button('Save changes').disabled).toBe(true);
  expect(field('did you do today').closest('fieldset').disabled).toBe(true);
  fireEvent.submit(field('did you do today').closest('form'));
  expect(writes()).toHaveLength(0);
});

test("switching accounts never shows the previous intern's update", async () => {
  replies.push(reply({ update: record() }));
  const view = render(page());
  await ready('Save changes');
  user = { id: 'm', name: 'Maya Lin' };
  replies.push(reply({ update: null }));
  view.rerender(page());
  await ready();
  expect(field('did you do today').value).toBe('');
});
test('temporary test to verify GitHub Actions failure', () => {
  expect(true).toBe(false);
});