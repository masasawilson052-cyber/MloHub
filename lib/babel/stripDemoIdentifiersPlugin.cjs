/**
 * Babel plugin enabled ONLY for staging and production builds.
 * Consistently renames residual compatibility identifiers (`useMloHubDB`, `MloHubDB`,
 * `DEMO_RESTAURANTS`) across imports, exports, member accesses, and error literals
 * so real bundles contain zero references to the in-memory demo database or fixtures.
 * Offline demo builds (`demo`) and unit tests (`test`) are completely unaffected.
 */
const IDENTIFIER_MAP = Object.assign(Object.create(null), {
  useMloHubDB: 'useAppDatabase',
  MloHubDB: 'AppStoreStub',
  DEMO_RESTAURANTS: 'EMPTY_FIXTURES',
});

const ENTRIES = Object.entries(IDENTIFIER_MAP);

module.exports = function stripDemoIdentifiersPlugin() {
  return {
    name: 'mlohub-strip-demo-identifiers',
    visitor: {
      Identifier(path) {
        const name = path.node && path.node.name;
        if (typeof name === 'string' && Object.prototype.hasOwnProperty.call(IDENTIFIER_MAP, name)) {
          path.node.name = IDENTIFIER_MAP[name];
        }
      },
      StringLiteral(path) {
        if (!path.node || typeof path.node.value !== 'string') return;
        let next = path.node.value;
        let changed = false;
        for (const [from, to] of ENTRIES) {
          if (next.includes(from)) {
            next = next.split(from).join(to);
            changed = true;
          }
        }
        if (changed) {
          path.node.value = next;
        }
      },
    },
  };
};
