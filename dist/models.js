/** Core data types shared by every agent in the pack. */
export const finalReply = (t) => [...t.messages].reverse().find((m) => m.role === "assistant")?.content ?? "";
export const allReplies = (t) => t.messages.filter((m) => m.role === "assistant").map((m) => m.content).join("\n");
