import { createContext, useContext } from "react";

/** True while the app lock is showing. Sheets close themselves while it is, so nothing can sit on top of the lock. */
export const LockedCtx = createContext(false);
export const useIsLocked = () => useContext(LockedCtx);
