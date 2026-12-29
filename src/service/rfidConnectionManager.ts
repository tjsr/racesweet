export interface RfidConnection {
  close: () => Promise<void>;
}

export interface RfidConnectionOwnershipStore {
  /** Persist uncertainty before a connection attempt is made. */
  markUncertain: () => Promise<void>;
  /** Only call when device-side release has been verified. */
  markReleased: () => Promise<void>;
  isUncertain: () => Promise<boolean>;
}

export interface RfidConnectionManagerOptions {
  connect: () => Promise<RfidConnection>;
  ownership: RfidConnectionOwnershipStore;
}

/**
 * One instance must be owned by the designated decoder owner. The supplied
 * ownership store must be exclusively held across processes and restarts.
 */
export class RfidConnectionManager {
  private readonly options: RfidConnectionManagerOptions;
  private connection: RfidConnection | undefined;
  private pending: Promise<RfidConnection> | undefined;
  private closing: Promise<void> | undefined;
  private releasing: Promise<void> | undefined;
  private closeFailed: boolean = false;

  public constructor(options: RfidConnectionManagerOptions) {
    this.options = options;
  }

  public acquire = (): Promise<RfidConnection> => {
    if (this.closing || this.releasing) {
      return Promise.reject(
        new Error("Decoder connection is closing or being released."),
      );
    }
    if (this.closeFailed) {
      return Promise.reject(new Error('Decoder connection cleanup failed.'));
    }
    if (this.connection) {
      return Promise.resolve(this.connection);
    }
    if (this.pending) {
      return this.pending;
    }
    const attempt: Promise<RfidConnection> = this.options.ownership
      .isUncertain()
      .then((uncertain: boolean): Promise<void> => {
        if (uncertain) {
          throw new Error("Decoder connection release is uncertain.");
        }
        return this.options.ownership.markUncertain();
      })
      .then((): Promise<RfidConnection> => this.options.connect())
      .then((connection: RfidConnection): RfidConnection => {
        this.connection = connection;
        return connection;
      });
    this.pending = attempt;
    void attempt.then(
      (): void => {
        this.pending = undefined;
      },
      (): void => {
        this.pending = undefined;
      },
    );
    return attempt;
  };

  public close = (): Promise<void> => {
    if (this.closing) {
      return this.closing;
    }
    const pending: Promise<RfidConnection | undefined> = this.pending
      ? this.pending
      : Promise.resolve(this.connection);
    const closing: Promise<void> = pending.then(
      (connection: RfidConnection | undefined): Promise<void> => {
        if (!connection) {
          return Promise.resolve();
        }
      return connection.close().then(
        (): void => {
          this.connection = undefined;
          this.closeFailed = false;
        },
        (error: Error): never => {
          this.closeFailed = true;
          throw error;
        },
      );
      },
    );
    this.closing = closing;
    void closing.then(
      (): void => {
        this.closing = undefined;
      },
      (): void => {
        this.closing = undefined;
      },
    );
    return closing;
  };

  /** Invoke only after an authorized operator or device verifies release. */
  public confirmReleased = (): Promise<void> => {
    if (this.pending || this.connection || this.closing || this.releasing) {
      return Promise.reject(
        new Error("Decoder connection has not been closed locally."),
      );
    }
    const releasing: Promise<void> = this.options.ownership.markReleased();
    this.releasing = releasing;
    void releasing.then(
      (): void => {
        this.releasing = undefined;
      },
      (): void => {
        this.releasing = undefined;
      },
    );
    return releasing;
  };
}
