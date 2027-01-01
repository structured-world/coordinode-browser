import type { IOperationServiceClient } from "../protos/coordinode/v1/operation/operation.client";
import {
  OperationRef,
  OperationState,
} from "../protos/coordinode/v1/operation/operation";
import { RpcError, type RpcOptions } from "@protobuf-ts/runtime-rpc";

// Persist the reference before transport. No statement or authentication data is stored.
export function operations(
  client: IOperationServiceClient,
  scope: string,
  options: (s: AbortSignal) => RpcOptions,
) {
  const key = "coordinode-browser/operations/" + scope;
  let resumed = false;
  const pending = () => localStorage.getItem(key + "/pending") ?? undefined;
  function locked<T>(task: () => Promise<T>) {
    if (!navigator.locks)
      throw Error("Operation tracking requires Web Locks on a secure origin");
    return navigator.locks.request(key, task);
  }
  async function finish(ref: OperationRef, opts: RpcOptions) {
    const { issuer, deployment, incarnation, sequence } = ref;
    await client.acknowledgeOperations(
      { issuer, deployment, incarnation, sequences: [sequence] },
      opts,
    ).response;
    localStorage.removeItem(key + "/pending");
  }
  async function track<T>(
    signal: AbortSignal,
    send: (ref: OperationRef) => Promise<T>,
  ) {
    return locked(async () => {
      if (pending())
        throw Error(
          "Resolve the previous operation under Database / Operations before another write",
        );
      const opts = options(signal);
      const saved = localStorage.getItem(key);
      let operation: OperationRef;
      if (saved && resumed) {
        operation = OperationRef.fromJsonString(saved);
      } else if (saved) {
        const previous = OperationRef.fromJsonString(saved);
        const { issuer, sequence } = previous;
        let incarnation = previous.incarnation;
        const { nextSequence, deployment } = await client
          .resumeIssuer({ issuer, incarnation, nextSequence: sequence }, opts)
          .response.catch(async (error) => {
            if (
              !(error instanceof RpcError) ||
              error.code !== "FAILED_PRECONDITION"
            )
              throw error;
            const enrolled = await client.enrollIssuer({ issuer }, opts)
              .response;
            incarnation = enrolled.incarnation;
            return enrolled;
          });
        if (
          !deployment.every((v, i) => previous.deployment[i] === v) ||
          deployment.length !== previous.deployment.length
        )
          throw Error("The server deployment changed");
        operation = { issuer, incarnation, sequence: nextSequence, deployment };
      } else {
        const issuer = crypto.getRandomValues(new Uint8Array(16));
        const { incarnation, nextSequence, deployment } =
          await client.enrollIssuer({ issuer }, opts).response;
        operation = { issuer, incarnation, sequence: nextSequence, deployment };
      }
      localStorage.setItem(
        key,
        OperationRef.toJsonString({
          ...operation,
          sequence: operation.sequence + 1n,
        }),
      );
      resumed = true;
      localStorage.setItem(
        key + "/pending",
        OperationRef.toJsonString(operation),
      );
      const result = await send(operation).catch((error) => {
        resumed = false;
        throw error;
      });
      try {
        await finish(operation, opts);
      } catch {
        console.warn("Operation acknowledgment pending");
      }
      return result;
    });
  }
  async function resolve(exclude: boolean, signal: AbortSignal) {
    return locked(async () => {
      const saved = pending();
      if (!saved) throw Error("No pending operation");
      const operation = OperationRef.fromJsonString(saved);
      const opts = options(signal);
      const { state, commitTs } = await client.resolveOperation(
        { operation, exclude },
        opts,
      ).response;
      if (
        state === OperationState.COMMITTED ||
        state === OperationState.ABORTED
      )
        await finish(operation, opts);
      if (state === OperationState.RETIRED)
        localStorage.removeItem(key + "/pending");
      return (
        OperationState[state] +
        (state === OperationState.COMMITTED
          ? " · " + commitTs
          : state === OperationState.UNKNOWN
            ? " · May still commit. Do not retry."
            : state === OperationState.RETIRED
              ? " · Outcome no longer available. Check data before retrying."
              : "")
      );
    });
  }
  return { track, resolve, pending };
}
