import { createContext, useContext } from 'react';

export const UserCtx = createContext(null);
export const useUser = () => useContext(UserCtx);

export const Logo = () => (
  <span className="logo">
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <g fill="currentColor">
        <circle cx="6" cy="26" r="3.4" />
        <circle cx="16" cy="26" r="3.4" />
        <circle cx="16" cy="16" r="3.4" />
        <circle cx="26" cy="26" r="3.4" />
        <circle cx="26" cy="16" r="3.4" />
      </g>
      <circle className="logo-top" cx="26" cy="6" r="4" />
    </svg>
    Marksense
  </span>
);
