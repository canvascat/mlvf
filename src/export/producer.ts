import type { ProducerInfo } from "../helpers/schema";

function clean(value: string | undefined): string | undefined {
  const text = value?.trim().replace(/^@+/, "").trim();
  return text ? text : undefined;
}

/**
 * 从环境变量读制作人账号，写在项目根目录 `.env`（nub 启动时读入）：
 * `PRODUCER_BILIBILI`、`PRODUCER_GITHUB`。都没配就返回 undefined，画面里不显示。
 */
export function resolveProducer(
  env: NodeJS.ProcessEnv = process.env,
): ProducerInfo | undefined {
  const bilibili = clean(env.PRODUCER_BILIBILI);
  const github = clean(env.PRODUCER_GITHUB);
  if (!bilibili && !github) {
    return undefined;
  }
  return {
    ...(bilibili ? { bilibili } : {}),
    ...(github ? { github } : {}),
  };
}
