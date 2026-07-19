// Mirrors the async shape of the Claude artifact storage API so the component
// code stays unchanged. Backed by localStorage, which persists on-device and
// survives closing the app / restarting the phone.

export const storage = {
  async get(key) {
    const value = localStorage.getItem(key);
    if (value === null) {
      // Matches the artifact API's behaviour: missing keys throw rather than
      // returning null, and the caller already handles that.
      throw new Error(`No stored value for "${key}"`);
    }
    return { key, value };
  },

  async set(key, value) {
    try {
      localStorage.setItem(key, value);
      return { key, value };
    } catch (e) {
      // Quota exceeded, or Safari private browsing. Return null so the UI
      // can show its "couldn't save" warning instead of failing silently.
      return null;
    }
  },

  async delete(key) {
    localStorage.removeItem(key);
    return { key, deleted: true };
  },
};
