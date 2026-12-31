export class SqliteIntervisionRepository {
  #queries;
  constructor(database) {
    const publicMeetingFields = 'id, topic, starts_at AS startsAt, capacity, free_seats AS freeSeats, price_rub AS priceRub';
    const listPublicMeetings = database.prepare(`
      SELECT ${publicMeetingFields} FROM intervision_meetings WHERE visible = 1 ORDER BY starts_at, id
    `);
    const listMeetings = database.prepare(`
      SELECT ${publicMeetingFields}, visible FROM intervision_meetings ORDER BY starts_at, id
    `);
    const insertMeeting = database.prepare(`
      INSERT INTO intervision_meetings (id, topic, starts_at, capacity, free_seats, price_rub)
      VALUES (?, ?, ?, ?, ?, ?) RETURNING ${publicMeetingFields}, visible
    `);
    const updateMeeting = database.prepare(`
      UPDATE intervision_meetings SET topic = ?, starts_at = ?, capacity = ?, free_seats = ?, price_rub = ?
      WHERE id = ? RETURNING ${publicMeetingFields}, visible
    `);
    const setMeetingVisibility = database.prepare(`
      UPDATE intervision_meetings SET visible = ? WHERE id = ? RETURNING ${publicMeetingFields}, visible
    `);

    this.#queries = { listPublicMeetings, listMeetings, insertMeeting, updateMeeting, setMeetingVisibility };
  }

  listPublicMeetings() {
    return this.#queries.listPublicMeetings.all();
  }

  listMeetings() {
    return this.#queries.listMeetings.all();
  }

  insertMeeting(id, topic, startsAt, capacity, freeSeats, priceRub) {
    return this.#queries.insertMeeting.get(id, topic, startsAt, capacity, freeSeats, priceRub);
  }

  updateMeeting(topic, startsAt, capacity, freeSeats, priceRub, id) {
    return this.#queries.updateMeeting.get(topic, startsAt, capacity, freeSeats, priceRub, id);
  }

  setMeetingVisibility(visible, id) {
    return this.#queries.setMeetingVisibility.get(visible, id);
  }
}
