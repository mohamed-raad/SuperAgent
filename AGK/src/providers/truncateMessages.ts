import type { Message } from "../types/index.js";

const MAX_MESSAGES = 4;
const MAX_CONTENT_LENGTH = 800;
const MAX_SYSTEM_LENGTH = 500;

export function truncateMessages(messages: Message[]): Message[] {
  if (messages.length <= MAX_MESSAGES) {
    return messages.map(m => truncateContent(m));
  }

  // Keep first system message (heavily trimmed) + last N messages
  const system_msgs = messages.filter(m => m.role === "system");
  const non_system = messages.filter(m => m.role !== "system");

  const first_system = system_msgs[0];
  const recent = non_system.slice(-MAX_MESSAGES);

  const result: Message[] = [];
  if (first_system) result.push(truncateContent(first_system, true));
  result.push(...recent.map(m => truncateContent(m)));

  return result;
}

function truncateContent(message: Message, isSystem = false): Message {
  // System prompts get cut hard
  if (isSystem && message.content && message.content.length > MAX_SYSTEM_LENGTH) {
    return {
      ...message,
      content: message.content.slice(0, MAX_SYSTEM_LENGTH) + "\n...[truncated]",
    };
  }

  // Tool messages trimmed aggressively
  if (message.role === "tool" && message.content && message.content.length > 200) {
    return {
      ...message,
      content: message.content.slice(0, 200) + "\n...[truncated]",
    };
  }

  // Skip assistant messages with null/empty content
  if (message.role === "assistant" && (!message.content || message.content.trim() === "")) {
    return message;
  }

  if (!message.content || message.content.length <= MAX_CONTENT_LENGTH) {
    return message;
  }
  return {
    ...message,
    content: message.content.slice(0, MAX_CONTENT_LENGTH) + "\n...[truncated]",
  };
}
