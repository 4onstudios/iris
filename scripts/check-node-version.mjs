const minimum = [22, 13, 0];
const current = process.versions.node.split(".").map(Number);
const supported = minimum.reduce((comparison, part, index) => {
  if (comparison !== 0) return comparison;
  return (current[index] ?? 0) - part;
}, 0) >= 0;

if (!supported) {
  console.error(`Node.js >=${minimum.join(".")} is required; current version is ${process.version}. Run \"nvm use\" and reinstall dependencies.`);
  process.exit(1);
}