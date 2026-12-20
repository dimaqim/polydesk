import { z } from "zod";

const input = z.string().max(80);
export const tradeDraftSchema = z.object({
  updatedAt: z.number().finite().nonnegative(),
  marketId: z.string().max(200).optional(),
  eventTabs: z.array(z.string().max(200)).max(10).optional(),
  tabMarketIds: z
    .record(z.string().max(200), z.string().max(200))
    .refine((v) => Object.keys(v).length <= 10)
    .optional(),
  walletIds: z.array(z.string().max(200)).max(100).optional(),
  fundingDirection: z.enum(["Пополнение", "Вывод"]).optional(),
  outcomeId: z.string().max(200).optional(),
  url: z.string().max(2000).optional(),
  side: z.enum(["Buy", "Sell"]).optional(),
  type: z.enum(["Market", "Limit"]).optional(),
  amount: input.optional(),
  limit: input.optional(),
  allocation: z
    .enum(["Per wallet", "Total budget", "% available", "Custom"])
    .optional(),
  custom: z
    .record(z.string().max(200), input)
    .refine((value) => Object.keys(value).length <= 100)
    .optional(),
  tif: z.enum(["FAK", "FOK", "GTC", "GTD"]).optional(),
  maxPrice: input.optional(),
  slippage: input.optional(),
  expires: input.optional(),
  submissionMode: z.enum(["parallel", "sequential"]).optional(),
});
export type TradeDraft = z.infer<typeof tradeDraftSchema>;

export function newestDraft(...values: unknown[]): TradeDraft | undefined {
  return values
    .flatMap((value) => {
      const result = tradeDraftSchema.safeParse(value);
      return result.success ? [result.data] : [];
    })
    .sort((a, b) => b.updatedAt - a.updatedAt)[0];
}
