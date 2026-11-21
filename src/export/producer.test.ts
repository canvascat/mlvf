import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveProducer } from "./producer";

test("没有配置账号时返回 undefined", () => {
  assert.equal(resolveProducer({}), undefined);
  assert.equal(
    resolveProducer({ PRODUCER_BILIBILI: "  ", PRODUCER_GITHUB: "" }),
    undefined,
  );
});

test("读取 B 站和 GitHub 账号，去掉空白和开头的 @", () => {
  assert.deepEqual(
    resolveProducer({
      PRODUCER_BILIBILI: " @某某某 ",
      PRODUCER_GITHUB: "canvascat",
    }),
    { bilibili: "某某某", github: "canvascat" },
  );
});

test("只配置一个时只带一个", () => {
  assert.deepEqual(resolveProducer({ PRODUCER_GITHUB: "canvascat" }), {
    github: "canvascat",
  });
});
