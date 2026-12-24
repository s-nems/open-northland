/** IPC channels behind `window.desktop.account`; the renderer only sees the preload's bridge. */
export const ACCOUNT_REQUEST_CHANNEL = 'account:request';
export const SIGN_IN_OUTSIDE_CHANNEL = 'account:sign-in-outside';
export const COMPLETE_OUTSIDE_CHANNEL = 'account:complete-outside';
export const CANCEL_OUTSIDE_CHANNEL = 'account:cancel-outside';
