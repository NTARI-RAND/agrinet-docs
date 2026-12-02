const { appendFileSync } = require("node:fs");

// The stream serializes compact collections. Persistence uses indented JSON.
const stringify = JSON.stringify;
JSON.stringify = function (value, replacer, space) {
  if (value?.type === "FeatureCollection" && space === undefined) {
    appendFileSync(process.env.REGISTRY_TEST_FRAME_TRACE, ".");
  }
  return stringify(value, replacer, space);
};
