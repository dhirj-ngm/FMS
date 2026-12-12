import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BeltBoard } from "../src/dashboard/BeltBoard.tsx";

const build = { model: { name: "Bench scale", code: "BS-1" } };
const render = (currentBuild, shelvedBuilds = []) =>
  renderToStaticMarkup(createElement(BeltBoard, {
    belts: [{ id: "a", name: "Line A", buildsCompletedToday: 4, currentBuild, shelvedBuilds }],
  }));

test("an idle belt retains its daily count", () => {
  assert.match(render(null), /Idle<\/td><td>4</);
});

test("running model takes priority over shelved models", () => {
  const html = render(build, [{ model: { name: "Other" } }]);
  assert.match(html, /Bench scale.*BS-1.*Running · 1 shelved/);
  assert.doesNotMatch(html, /Other/);
});

test("display a shelved model only when unambiguous", () => {
  assert.match(render(null, [build]), /Bench scale.*1 shelved/);
  const multiple = render(null, [build, build]);
  assert.match(multiple, /2 shelved/);
  assert.doesNotMatch(multiple, /Bench scale/);
});
