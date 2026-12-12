// Empty fixtures stub for staging and production builds (Proxy avoids demo identifiers in bundle)
module.exports = new Proxy(
  {
    __esModule: true,
    default: [],
  },
  {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (typeof prop === 'symbol') return undefined;
      return [];
    },
  }
);
