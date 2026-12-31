export class ConsultationError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
