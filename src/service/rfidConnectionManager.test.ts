import {
  type RfidConnection,
  RfidConnectionManager,
  type RfidConnectionOwnershipStore,
} from "./rfidConnectionManager.js";

describe("RFID connection manager", (): void => {
  it("shares concurrent connection attempts and requires verified release", async (): Promise<void> => {
    let uncertain: boolean = false;
    const ownership: RfidConnectionOwnershipStore = {
      isUncertain: async (): Promise<boolean> => uncertain,
      markReleased: async (): Promise<void> => {
        uncertain = false;
      },
      markUncertain: async (): Promise<void> => {
        uncertain = true;
      },
    };
    const connection: RfidConnection = {
      close: vi.fn(async (): Promise<void> => undefined),
    };
    const connect = vi.fn(async (): Promise<RfidConnection> => connection);
    const manager: RfidConnectionManager = new RfidConnectionManager({
      connect,
      ownership,
    });
    const attempts: Promise<RfidConnection>[] = Array.from(
      { length: 100 },
      (): Promise<RfidConnection> => manager.acquire(),
    );
    expect(await Promise.all(attempts)).toEqual(
      Array<RfidConnection>(100).fill(connection),
    );
    expect(connect).toHaveBeenCalledTimes(1);
    expect(await manager.acquire()).toBe(connection);
    await expect(manager.confirmReleased()).rejects.toThrow("not been closed");
    await manager.close();
    expect(connection.close).toHaveBeenCalledTimes(1);
    await expect(manager.acquire()).rejects.toThrow("release is uncertain");
    await manager.confirmReleased();
    expect(await manager.acquire()).toBe(connection);
    expect(connect).toHaveBeenCalledTimes(2);
  });

  it("retains uncertainty on failed connection and close", async (): Promise<void> => {
    let uncertain: boolean = false;
    const ownership: RfidConnectionOwnershipStore = {
      isUncertain: async (): Promise<boolean> => uncertain,
      markReleased: async (): Promise<void> => {
        uncertain = false;
      },
      markUncertain: async (): Promise<void> => {
        uncertain = true;
      },
    };
    const connection: RfidConnection = {
      close: async (): Promise<void> => {
        throw new Error("close failed");
      },
    };
    const connect = vi
      .fn()
      .mockRejectedValueOnce(new Error("connection failed"))
      .mockResolvedValue(connection);
    const manager: RfidConnectionManager = new RfidConnectionManager({
      connect,
      ownership,
    });
    await expect(manager.acquire()).rejects.toThrow("connection failed");
    await expect(manager.acquire()).rejects.toThrow("release is uncertain");
    await manager.confirmReleased();
    await manager.acquire();
    await expect(manager.close()).rejects.toThrow("close failed");
    await expect(manager.confirmReleased()).rejects.toThrow("not been closed");
    await expect(manager.acquire()).rejects.toThrow("cleanup failed");
  });

  it("prevents opening a connection during close or release", async (): Promise<void> => {
    let finishClose: (() => void) | undefined;
    let finishRelease: (() => void) | undefined;
    const ownership: RfidConnectionOwnershipStore = {
      isUncertain: async (): Promise<boolean> => false,
      markReleased: (): Promise<void> =>
        new Promise<void>((resolve: () => void): void => {
          finishRelease = resolve;
        }),
      markUncertain: async (): Promise<void> => undefined,
    };
    const connection: RfidConnection = {
      close: (): Promise<void> =>
        new Promise<void>((resolve: () => void): void => {
          finishClose = resolve;
        }),
    };
    const manager: RfidConnectionManager = new RfidConnectionManager({
      connect: async (): Promise<RfidConnection> => connection,
      ownership,
    });
    await manager.acquire();
    const firstClose: Promise<void> = manager.close();
    expect(manager.close()).toBe(firstClose);
    await expect(manager.acquire()).rejects.toThrow("closing");
    await Promise.resolve();
    finishClose!();
    await firstClose;
    const release: Promise<void> = manager.confirmReleased();
    await expect(manager.acquire()).rejects.toThrow("released");
    await expect(manager.confirmReleased()).rejects.toThrow("not been closed");
    finishRelease!();
    await release;
  });
});
