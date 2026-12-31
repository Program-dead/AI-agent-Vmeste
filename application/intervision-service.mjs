import { ApplicationError } from './application-error.mjs';

function exposeMeeting({ startsAt, visible, ...fields }) {
  const meeting = { ...fields, startsAt: new Date(startsAt).toISOString() };
  if (visible !== undefined) meeting.visible = Boolean(visible);
  return meeting;
}

export class IntervisionService {
  #repository;
  #newId;

  constructor({ repository, newId }) {
    this.#repository = repository;
    this.#newId = newId;
  }

  publicMeetings() {
    return this.#repository.listPublicMeetings().map(exposeMeeting);
  }

  meetings() {
    return this.#repository.listMeetings().map(exposeMeeting);
  }

  saveMeeting(id, { topic, startsAt, capacity, freeSeats, priceRub }) {
    const values = [topic, startsAt, capacity, freeSeats, priceRub];
    const row = id ? this.#repository.updateMeeting(...values, id) : this.#repository.insertMeeting(this.#newId(), ...values);
    if (!row) throw new ApplicationError(404, 'Встреча не найдена.');
    return exposeMeeting(row);
  }

  setMeetingVisibility(id, visible) {
    const row = this.#repository.setMeetingVisibility(Number(visible), id);
    if (!row) throw new ApplicationError(404, 'Встреча не найдена.');
    return exposeMeeting(row);
  }
}
