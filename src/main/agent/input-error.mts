// Only authored validation messages may cross IPC. Native errors can contain local paths.
export class InputError extends Error {}
