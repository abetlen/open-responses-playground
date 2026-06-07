"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";

import {
  MinusCircle,
  PlusCircle,
  Settings,
  Clipboard,
  ClipboardCheck,
  Settings2,
  X,
  Wrench,
  Plus,
  Pencil,
  ArrowDown,
  Type,
  Image,
  Check,
  Paperclip,
  Sun,
  Moon,
  FileAudio,
} from "lucide-react";

import { Dialog, Tab } from "@headlessui/react";

import Markdown from "react-markdown";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import {
  oneLight as light,
  oneDark as dark,
} from "react-syntax-highlighter/dist/esm/styles/prism";
import remarkGfm from "remark-gfm";
import rehypeKatex from "rehype-katex";
import remarkMath from "remark-math";
import "katex/dist/katex.min.css"; // `rehype-katex` does not import the CSS for you

import CodeMirror from "@uiw/react-codemirror";
import { json } from "@codemirror/lang-json";

import React from "react";
import { useTheme } from "next-themes";

type PlaygroundRole = "system" | "developer" | "user" | "assistant";

type PlaygroundUserTextContentBlock = {
  type: "text";
  text: string;
};

type PlaygroundUserImageContentBlock = {
  type: "image_url";
  image_url: {
    url: string;
  };
};

type PlaygroundUserFileContentBlock = {
  type: "input_file";
  filename?: string;
  file_data?: string;
  file_id?: string;
  file_url?: string;
  mime_type?: string;
};

type PlaygroundUserContentBlock =
  | PlaygroundUserTextContentBlock
  | PlaygroundUserImageContentBlock
  | PlaygroundUserFileContentBlock;

type AssistantTextContentBlock = {
  type: "text";
  text: string;
};

type AssistantThinkingContentBlock = {
  type: "thinking";
  thinking: string;
  signature?: string;
};

type AssistantRefusalContentBlock = {
  type: "refusal";
  refusal: string;
};

type AssistantContentBlock =
  | AssistantTextContentBlock
  | AssistantThinkingContentBlock
  | AssistantRefusalContentBlock;

type ResponseTool = Record<string, unknown> & { type: string };

type ResponseFunctionToolCall = {
  type: "function_call";
  call_id: string;
  name: string;
  arguments: string;
  id?: string;
  status?: string;
};

type ResponseToolChoice =
  | "auto"
  | "none"
  | "required"
  | Record<string, unknown>;

type PlaygroundAssistantMessage = {
  role: "assistant";
  content?: string | AssistantContentBlock[] | null;
  tool_calls?: ResponseFunctionToolCall[];
};

type PlaygroundMessage =
  | {
      role: Exclude<PlaygroundRole, "assistant">;
      content?: string | PlaygroundUserContentBlock[] | null;
    }
  | PlaygroundAssistantMessage;

type ResponseRequestMessage = {
  type: "message";
  role: PlaygroundRole;
  content:
    | string
    | (
        | { type: "input_text"; text: string }
        | { type: "input_image"; image_url: string }
        | {
            type: "input_file";
            filename?: string;
            file_data?: string;
            file_id?: string;
            file_url?: string;
          }
        | { type: "output_text"; text: string }
        | { type: "refusal"; refusal: string }
      )[];
};

type ResponseInputItem = ResponseRequestMessage | ResponseFunctionToolCall;

type ResponseCreateResult =
  | { kind: "json"; response: unknown }
  | { kind: "stream"; stream: ReadableStream<Uint8Array> };

const getResponsesEndpoint = (baseURL: string | null) => {
  const normalizedBaseURL =
    baseURL && baseURL.trim() !== ""
      ? baseURL.trim()
      : "https://api.openai.com/v1";
  return `${normalizedBaseURL.replace(/\/+$/, "")}/responses`;
};

const createResponse = async (
  messages: PlaygroundMessage[],
  settings: Settings,
  tools: ResponseTool[],
  toolChoice: ResponseToolChoice,
  { signal }: { signal: AbortSignal }
): Promise<ResponseCreateResult> => {
  const baseURL = localStorage.getItem("baseURL");
  const apiKey = localStorage.getItem("apiKey") || "";
  const payload = buildResponseCreatePayload(
    messages,
    settings,
    tools,
    toolChoice
  );

  const response = await fetch(getResponsesEndpoint(baseURL), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
    signal,
  });

  if (!response.ok) {
    throw new Error(await getResponseErrorMessage(response));
  }

  if (settings.stream) {
    if (!response.body) {
      throw new Error("Response stream is empty.");
    }
    return { kind: "stream", stream: response.body };
  }

  return { kind: "json", response: await response.json() };
};

async function copyToClipboard(textToCopy: string) {
  // Navigator clipboard api needs a secure context (https)
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(textToCopy);
  } else {
    // Use the 'out of viewport hidden text area' trick
    const textArea = document.createElement("textarea");
    textArea.value = textToCopy;

    // Move textarea out of the viewport so it's not visible
    textArea.style.position = "absolute";
    textArea.style.left = "-999999px";

    document.body.prepend(textArea);
    textArea.select();

    try {
      document.execCommand("copy");
    } catch (error) {
      console.error(error);
    } finally {
      textArea.remove();
    }
  }
}

const reactMarkdownComponents = (theme: {
  [key: string]: React.CSSProperties;
}) => ({
  h1: (props: any) => {
    const { children, ...rest } = props;
    return <h1 className="text-2xl font-bold">{children}</h1>;
  },
  h2: (props: any) => {
    const { children, ...rest } = props;
    return <h2 className="text-xl font-bold">{children}</h2>;
  },
  h3: (props: any) => {
    const { children, ...rest } = props;
    return <h3 className="text-lg font-bold">{children}</h3>;
  },
  // list
  ul: (props: any) => {
    const { children, ...rest } = props;
    return <ul className="list-disc pl-8 whitespace-normal">{children}</ul>;
  },
  ol: (props: any) => {
    const { children, ...rest } = props;
    return (
      <ol className="list-decimal pl-8 whitespace-normal">{children}</ol>
    );
  },
  li: (props: any) => {
    const { children, ...rest } = props;
    return <li className="[&>p]:inline">{children}</li>;
  },
  // links
  a: (props: any) => {
    const { children, ...rest } = props;
    return (
      <a className="text-blue-500 hover:underline cursor-pointer" {...rest}>
        {children}
      </a>
    );
  },
  // tables
  table: (props: any) => {
    const { children, ...rest } = props;
    return <table className="w-full">{children}</table>;
  },
  thead: (props: any) => {
    const { children, ...rest } = props;
    return (
      <thead className="text-slate-500 dark:text-slate-400">{children}</thead>
    );
  },

  // code
  code: (props: any) => {
    const { children, className, ...rest } = props;
    const match = /language-(\w+)/.exec(className || "");
    const copyText = String(children).replace(/\n$/, "");

    return (
      <>
        {match ? (
          <span className="block">
            <SyntaxHighlighter
              style={theme}
              {...rest}
              PreTag="div"
              language={match[1]}
              wrapLines
              wrapLongLines
            >
              {copyText}
            </SyntaxHighlighter>
          </span>
        ) : (
          <code
            {...rest}
            className={className || "font-bold whitespace-pre-wrap"}
          >
            {children}
          </code>
        )}
      </>
    );
  },
});

type Settings = {
  model: string;
  instructions: string;
  background: boolean | null;
  contextManagement: string;
  conversation: string;
  include: string[];
  temperature: number;
  topP: number;
  topLogprobs: number;
  maxOutputTokens: number;
  maxToolCalls: number;
  metadata: string;
  parallelToolCalls: boolean | null;
  previousResponseId: string;
  prompt: string;
  promptCacheKey: string;
  promptCacheRetention: string;
  reasoningEffort: string;
  reasoningGenerateSummary: string;
  reasoningSummary: string;
  safetyIdentifier: string;
  serviceTier: string;
  store: boolean | null;
  stream: boolean;
  streamIncludeObfuscation: boolean | null;
  textFormat: "text" | "json_object" | "json_schema";
  textJsonSchemaName: string;
  textJsonSchemaDescription: string;
  textJsonSchema: string;
  textJsonSchemaStrict: boolean | null;
  textVerbosity: string;
  truncation: string;
  user: string;
};

const INITIAL_SETTINGS: Settings = {
  model: "gpt-5.5",
  instructions: "",
  background: null,
  contextManagement: "",
  conversation: "",
  include: [],
  temperature: 1,
  topP: 1,
  topLogprobs: -1,
  maxOutputTokens: -1,
  maxToolCalls: -1,
  metadata: "",
  parallelToolCalls: null,
  previousResponseId: "",
  prompt: "",
  promptCacheKey: "",
  promptCacheRetention: "",
  reasoningEffort: "",
  reasoningGenerateSummary: "",
  reasoningSummary: "",
  safetyIdentifier: "",
  serviceTier: "",
  store: null,
  stream: true,
  streamIncludeObfuscation: null,
  textFormat: "text",
  textJsonSchemaName: "response",
  textJsonSchemaDescription: "",
  textJsonSchema: '{\n  "type": "object",\n  "properties": {}\n}',
  textJsonSchemaStrict: null,
  textVerbosity: "",
  truncation: "",
  user: "",
};

const INITIAL_TOOLS: ResponseTool[] = [];

const INITIAL_TOOL_CHOICE: ResponseToolChoice = "auto";

const RESPONSE_INCLUDE_OPTIONS = [
  "code_interpreter_call.outputs",
  "computer_call_output.output.image_url",
  "file_search_call.results",
  "message.input_image.image_url",
  "message.output_text.logprobs",
  "reasoning.encrypted_content",
  "web_search_call.action.sources",
  "web_search_call.results",
];

const optionalString = (value: string) => {
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
};

const optionalNumber = (value: number) => {
  return Number.isFinite(value) && value >= 0 ? value : undefined;
};

const optionalBoolean = (value: boolean | null) => {
  return value === null ? undefined : value;
};

const parseOptionalJSON = (value: string, label: string) => {
  const trimmed = value.trim();
  if (trimmed === "") {
    return undefined;
  }

  try {
    return JSON.parse(trimmed);
  } catch {
    throw new Error(`${label} must be valid JSON.`);
  }
};

const parseOptionalJSONObject = (value: string, label: string) => {
  const parsed = parseOptionalJSON(value, label);
  if (parsed === undefined) {
    return undefined;
  }

  if (!isRecord(parsed) || Array.isArray(parsed)) {
    throw new Error(`${label} must be a JSON object.`);
  }

  return parsed;
};

const parseOptionalJSONArray = (value: string, label: string) => {
  const parsed = parseOptionalJSON(value, label);
  if (parsed === undefined) {
    return undefined;
  }

  if (!Array.isArray(parsed)) {
    throw new Error(`${label} must be a JSON array.`);
  }

  return parsed;
};

const parseOptionalConversation = (value: string) => {
  const trimmed = value.trim();
  if (trimmed === "") {
    return undefined;
  }

  return trimmed.startsWith("{")
    ? parseOptionalJSONObject(trimmed, "conversation")
    : trimmed;
};

const buildReasoningConfig = (settings: Settings) => {
  const reasoning = pruneUndefined({
    effort: optionalString(settings.reasoningEffort),
    generate_summary: optionalString(settings.reasoningGenerateSummary),
    summary: optionalString(settings.reasoningSummary),
  });

  return Object.keys(reasoning).length > 0 ? reasoning : undefined;
};

const buildStreamOptions = (settings: Settings) => {
  const streamOptions = pruneUndefined({
    include_obfuscation: optionalBoolean(settings.streamIncludeObfuscation),
  });

  return Object.keys(streamOptions).length > 0 ? streamOptions : undefined;
};

const buildTextConfig = (settings: Settings) => {
  const verbosity = optionalString(settings.textVerbosity);
  const strict = optionalBoolean(settings.textJsonSchemaStrict);

  if (settings.textFormat === "json_schema") {
    return pruneUndefined({
      format: pruneUndefined({
        type: "json_schema",
        name: optionalString(settings.textJsonSchemaName) ?? "response",
        description: optionalString(settings.textJsonSchemaDescription),
        schema:
          parseOptionalJSONObject(settings.textJsonSchema, "text JSON schema") ??
          {},
        strict,
      }),
      verbosity,
    });
  }

  if (settings.textFormat === "json_object") {
    return pruneUndefined({
      format: { type: "json_object" },
      verbosity,
    });
  }

  if (verbosity) {
    return pruneUndefined({
      format: { type: "text" },
      verbosity,
    });
  }

  return undefined;
};

const buildResponseCreatePayload = (
  messages: PlaygroundMessage[],
  settings: Settings,
  tools: ResponseTool[],
  toolChoice: ResponseToolChoice
) => {
  return pruneUndefined({
    background: optionalBoolean(settings.background),
    context_management: parseOptionalJSONArray(
      settings.contextManagement,
      "context_management"
    ),
    conversation: parseOptionalConversation(settings.conversation),
    include: settings.include.length > 0 ? settings.include : undefined,
    input: serializeMessagesForResponse(messages),
    instructions: optionalString(settings.instructions),
    max_output_tokens: optionalNumber(settings.maxOutputTokens),
    max_tool_calls: optionalNumber(settings.maxToolCalls),
    metadata: parseOptionalJSONObject(settings.metadata, "metadata"),
    model: settings.model,
    parallel_tool_calls: optionalBoolean(settings.parallelToolCalls),
    previous_response_id: optionalString(settings.previousResponseId),
    prompt: parseOptionalJSONObject(settings.prompt, "prompt"),
    prompt_cache_key: optionalString(settings.promptCacheKey),
    prompt_cache_retention: optionalString(settings.promptCacheRetention),
    reasoning: buildReasoningConfig(settings),
    safety_identifier: optionalString(settings.safetyIdentifier),
    service_tier: optionalString(settings.serviceTier),
    store: optionalBoolean(settings.store),
    stream: settings.stream,
    stream_options: settings.stream ? buildStreamOptions(settings) : undefined,
    temperature: Number.isFinite(settings.temperature)
      ? settings.temperature
      : undefined,
    text: buildTextConfig(settings),
    tool_choice: toolChoice === "auto" ? undefined : toolChoice,
    tools: tools.length > 0 ? tools : undefined,
    top_logprobs: optionalNumber(settings.topLogprobs),
    top_p: Number.isFinite(settings.topP) ? settings.topP : undefined,
    truncation: optionalString(settings.truncation),
    user: optionalString(settings.user),
  });
};

const normalizeBooleanOrNull = (value: unknown) => {
  return typeof value === "boolean" ? value : null;
};

const normalizeNumber = (value: unknown, fallback: number) => {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
};

const normalizeString = (value: unknown, fallback = "") => {
  return typeof value === "string" ? value : fallback;
};

const normalizeStringArray = (value: unknown) => {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
};

const normalizeTextFormat = (value: unknown): Settings["textFormat"] => {
  return value === "json_object" || value === "json_schema" || value === "text"
    ? value
    : "text";
};

const normalizeSettings = (value: unknown): Settings => {
  if (!isRecord(value)) {
    return INITIAL_SETTINGS;
  }

  return {
    model: normalizeString(value.model, INITIAL_SETTINGS.model),
    instructions: normalizeString(value.instructions),
    background: normalizeBooleanOrNull(value.background),
    contextManagement: normalizeString(value.contextManagement),
    conversation: normalizeString(value.conversation),
    include: normalizeStringArray(value.include),
    temperature: normalizeNumber(value.temperature, INITIAL_SETTINGS.temperature),
    topP: normalizeNumber(value.topP, INITIAL_SETTINGS.topP),
    topLogprobs: normalizeNumber(value.topLogprobs, INITIAL_SETTINGS.topLogprobs),
    maxOutputTokens: normalizeNumber(
      value.maxOutputTokens,
      INITIAL_SETTINGS.maxOutputTokens
    ),
    maxToolCalls: normalizeNumber(
      value.maxToolCalls,
      INITIAL_SETTINGS.maxToolCalls
    ),
    metadata: normalizeString(value.metadata),
    parallelToolCalls: normalizeBooleanOrNull(value.parallelToolCalls),
    previousResponseId: normalizeString(value.previousResponseId),
    prompt: normalizeString(value.prompt),
    promptCacheKey: normalizeString(value.promptCacheKey),
    promptCacheRetention: normalizeString(value.promptCacheRetention),
    reasoningEffort: normalizeString(value.reasoningEffort),
    reasoningGenerateSummary: normalizeString(value.reasoningGenerateSummary),
    reasoningSummary: normalizeString(value.reasoningSummary),
    safetyIdentifier: normalizeString(value.safetyIdentifier),
    serviceTier: normalizeString(value.serviceTier),
    store: normalizeBooleanOrNull(value.store),
    stream: typeof value.stream === "boolean" ? value.stream : true,
    streamIncludeObfuscation: normalizeBooleanOrNull(
      value.streamIncludeObfuscation
    ),
    textFormat: normalizeTextFormat(value.textFormat),
    textJsonSchemaName: normalizeString(
      value.textJsonSchemaName,
      INITIAL_SETTINGS.textJsonSchemaName
    ),
    textJsonSchemaDescription: normalizeString(value.textJsonSchemaDescription),
    textJsonSchema: normalizeString(
      value.textJsonSchema,
      INITIAL_SETTINGS.textJsonSchema
    ),
    textJsonSchemaStrict: normalizeBooleanOrNull(value.textJsonSchemaStrict),
    textVerbosity: normalizeString(value.textVerbosity),
    truncation: normalizeString(value.truncation),
    user: normalizeString(value.user),
  };
};

const normalizeResponseTools = (value: unknown): ResponseTool[] => {
  if (!Array.isArray(value)) {
    return INITIAL_TOOLS;
  }

  return value.filter(
    (tool): tool is ResponseTool =>
      isRecord(tool) && !Array.isArray(tool) && typeof tool.type === "string"
  );
};

const normalizeResponseToolChoice = (value: unknown): ResponseToolChoice => {
  if (value === "auto" || value === "none" || value === "required") {
    return value;
  }

  if (isRecord(value) && !Array.isArray(value)) {
    return value;
  }

  return INITIAL_TOOL_CHOICE;
};

const INITIAL_MESSAGES: PlaygroundMessage[] = [
  { role: "system", content: "You are a helpful assistant" },
  { role: "user", content: "" },
  // { role: "user", content: "What is the capital of France?" },
  // { role: "assistant", content: "Paris is the capital of France." },
  // {
  //   role: "user",
  //   content: [
  //     {
  //       type: "text",
  //       text: "What does this image say?",
  //     },
  //     {
  //       type: "image_url",
  //       image_url: {
  //         url: "https://user-images.githubusercontent.com/1991296/230134379-7181e485-c521-4d23-a0d6-f7b3b61ba524.png",
  //       },
  //     },
  //   ],
  // },
  // {
  //   role: "assistant",
  //   content: "The image says llama c++",
  // },
  // {
  //   role: "user",
  //   content: "Extract Jason is 30 years old.",
  // },
  // {
  //   role: "assistant",
  //   content: null,
  //   tool_calls: [
  //     {
  //       id: "call__0_User_cmpl-9dce87d7-1e16-4e40-b096-37ba7ae17dce",
  //       type: "function",
  //       function: {
  //         name: "User",
  //         arguments: '{ "name": "Jason", "age": 30 }',
  //       },
  //     },
  //   ],
  //   function_call: {
  //     name: "User",
  //     arguments: '{ "name": "Jason", "age": 30 }',
  //   },
  // },
  // {
  //   role: "user",
  //   content: "What is the capital of France and Germany?",
  // },
  // {
  //   role: "assistant",
  //   content: null,
  //   tool_calls: [
  //     {
  //       id: "call__0_get_capital_cmpl-9dce87d7-1e16-4e40-b096-37ba7ae17dce",
  //       type: "function",
  //       function: {
  //         name: "get_capital",
  //         arguments: '{ "country": "France" }',
  //       },
  //     },
  //     {
  //       id: "call__1_get_capital_cmpl-9dce87d7-1e16-4e40-b096-37ba7ae17dce",
  //       type: "function",
  //       function: {
  //         name: "get_capital",
  //         arguments: '{ "country": "Germany" }',
  //       },
  //     },
  //   ],
  // },
  // {
  //   role: "user",
  //   content: "What is the capital of France and Germany?",
  // },
  // {
  //   role: "assistant",
  //   function_call: {
  //     name: "get_capital",
  //     arguments: '{ "country": "France" }',
  //   },
  // },
];

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === "object" && value !== null;
};

const getFirstString = (...values: unknown[]) => {
  for (const value of values) {
    if (typeof value === "string") {
      return value;
    }
  }
  return null;
};

const collapseAssistantContent = (
  content: PlaygroundAssistantMessage["content"]
): PlaygroundAssistantMessage["content"] => {
  if (!Array.isArray(content)) {
    return content;
  }

  if (content.length === 0) {
    return undefined;
  }

  const textBlocks = content.filter(
    (block): block is AssistantTextContentBlock => block.type === "text"
  );

  if (textBlocks.length === content.length) {
    return textBlocks.map((block) => block.text).join("");
  }

  return content;
};

const appendAssistantContentBlock = (
  content: PlaygroundAssistantMessage["content"],
  block: AssistantContentBlock
): PlaygroundAssistantMessage["content"] => {
  if (block.type === "text" && block.text.length === 0) {
    return content ?? "";
  }

  if (block.type === "thinking" && block.thinking.length === 0) {
    return content;
  }

  if (block.type === "refusal" && block.refusal.length === 0) {
    return content;
  }

  if (content === undefined || content === null || content === "") {
    return block.type === "text" ? block.text : [block];
  }

  if (typeof content === "string") {
    if (block.type === "text") {
      return content + block.text;
    }

    return collapseAssistantContent([{ type: "text", text: content }, block]);
  }

  const blocks = [...content];
  const lastBlock = blocks[blocks.length - 1];

  if (block.type === "text" && lastBlock?.type === "text") {
    blocks[blocks.length - 1] = {
      ...lastBlock,
      text: lastBlock.text + block.text,
    };
    return collapseAssistantContent(blocks);
  }

  if (
    block.type === "thinking" &&
    lastBlock?.type === "thinking" &&
    lastBlock.signature === block.signature
  ) {
    blocks[blocks.length - 1] = {
      ...lastBlock,
      thinking: lastBlock.thinking + block.thinking,
      ...(block.signature ? { signature: block.signature } : {}),
    };
    return blocks;
  }

  if (block.type === "refusal" && lastBlock?.type === "refusal") {
    blocks[blocks.length - 1] = {
      ...lastBlock,
      refusal: lastBlock.refusal + block.refusal,
    };
    return blocks;
  }

  blocks.push(block);
  return collapseAssistantContent(blocks);
};

const normalizeThinkingEntries = (
  value: unknown
): Array<{ thinking: string; signature?: string }> => {
  if (typeof value === "string") {
    return [{ thinking: value }];
  }

  if (Array.isArray(value)) {
    return value.flatMap((item) => normalizeThinkingEntries(item));
  }

  if (!isRecord(value)) {
    return [];
  }

  const directThinking = getFirstString(
    value.thinking,
    value.text,
    value.content,
    value.reasoning
  );
  if (directThinking !== null) {
    return [
      {
        thinking: directThinking,
        ...(typeof value.signature === "string"
          ? { signature: value.signature }
          : {}),
      },
    ];
  }

  return [
    ...normalizeThinkingEntries(value.summary),
    ...normalizeThinkingEntries(value.content),
  ];
};

const normalizeAssistantContentBlock = (
  value: unknown
): AssistantContentBlock | null => {
  if (!isRecord(value)) {
    return null;
  }

  if (value.type === "text" && typeof value.text === "string") {
    return { type: "text", text: value.text };
  }

  if (value.type === "refusal" && typeof value.refusal === "string") {
    return { type: "refusal", refusal: value.refusal };
  }

  if (value.type === "thinking") {
    const thinking = getFirstString(value.thinking, value.text, value.content);
    if (thinking !== null) {
      return {
        type: "thinking",
        thinking,
        ...(typeof value.signature === "string"
          ? { signature: value.signature }
          : {}),
      };
    }
  }

  return null;
};

const normalizeAssistantContent = (
  value: unknown
): PlaygroundAssistantMessage["content"] => {
  if (typeof value === "string") {
    return value;
  }

  if (value === null || value === undefined) {
    return value;
  }

  const rawParts = Array.isArray(value) ? value : [value];
  const blocks: AssistantContentBlock[] = [];

  for (const rawPart of rawParts) {
    const normalizedBlock = normalizeAssistantContentBlock(rawPart);
    if (normalizedBlock) {
      blocks.push(normalizedBlock);
      continue;
    }

    for (const thinkingEntry of normalizeThinkingEntries(rawPart)) {
      blocks.push({
        type: "thinking",
        thinking: thinkingEntry.thinking,
        ...(thinkingEntry.signature
          ? { signature: thinkingEntry.signature }
          : {}),
      });
    }
  }

  return collapseAssistantContent(blocks.length > 0 ? blocks : undefined);
};

const mergeAssistantContent = (
  content: PlaygroundAssistantMessage["content"],
  nextContent: PlaygroundAssistantMessage["content"]
): PlaygroundAssistantMessage["content"] => {
  if (nextContent === undefined) {
    return content;
  }

  if (nextContent === null) {
    return content ?? null;
  }

  if (typeof nextContent === "string") {
    return appendAssistantContentBlock(content, {
      type: "text",
      text: nextContent,
    });
  }

  return nextContent.reduce(
    (currentContent, block) =>
      appendAssistantContentBlock(currentContent, block),
    content
  );
};

const appendThinkingToAssistantContent = (
  content: PlaygroundAssistantMessage["content"],
  value: unknown
) => {
  return normalizeThinkingEntries(value).reduce(
    (currentContent, entry) =>
      appendAssistantContentBlock(currentContent, {
        type: "thinking",
        thinking: entry.thinking,
        ...(entry.signature ? { signature: entry.signature } : {}),
      }),
    content
  );
};

const normalizeAssistantMessage = (value: unknown): PlaygroundAssistantMessage => {
  const message = isRecord(value) ? value : {};
  const {
    content: rawContent,
    refusal,
    thinking,
    reasoning,
    reasoning_content,
    summary,
    role: _role,
    ...rest
  } = message;

  let content: PlaygroundAssistantMessage["content"] = undefined;
  content = appendThinkingToAssistantContent(content, thinking);
  content = appendThinkingToAssistantContent(content, reasoning);
  content = appendThinkingToAssistantContent(content, reasoning_content);
  content = appendThinkingToAssistantContent(content, summary);
  content = mergeAssistantContent(content, normalizeAssistantContent(rawContent));

  if (typeof refusal === "string") {
    content = appendAssistantContentBlock(content, {
      type: "refusal",
      refusal,
    });
  }

  const normalizedMessage: PlaygroundAssistantMessage = {
    ...(rest as Omit<PlaygroundAssistantMessage, "role" | "content">),
    role: "assistant",
  };

  if (content !== undefined) {
    normalizedMessage.content = content;
  } else if (rawContent === null) {
    normalizedMessage.content = null;
  }

  return normalizedMessage;
};

const normalizePlaygroundMessages = (value: unknown): PlaygroundMessage[] => {
  if (!Array.isArray(value)) {
    return INITIAL_MESSAGES;
  }

  const messages = value.flatMap((message) => {
    if (!isRecord(message) || typeof message.role !== "string") {
      return [];
    }

    if (message.role === "assistant") {
      return [normalizeAssistantMessage(message)];
    }

    return [message as PlaygroundMessage];
  });

  return messages.length > 0 ? messages : INITIAL_MESSAGES;
};

const serializeAssistantContent = (
  content: PlaygroundAssistantMessage["content"]
) => {
  if (typeof content === "string" || content === null || content === undefined) {
    return content;
  }

  return content
    .flatMap((block) => {
      if (block.type === "text") {
        return [block.text];
      }

      if (block.type === "refusal") {
        return [block.refusal];
      }

      return [];
    })
    .join("\n\n");
};

const pruneUndefined = <T extends Record<string, unknown>>(value: T) => {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined)
  ) as Partial<T>;
};

const getResponseErrorMessage = async (response: Response) => {
  const fallback = `${response.status} ${response.statusText}`.trim();
  const text = await response.text();
  if (!text) {
    return fallback;
  }

  try {
    const parsed = JSON.parse(text);
    if (isRecord(parsed.error) && typeof parsed.error.message === "string") {
      return parsed.error.message;
    }
  } catch {
    return text;
  }

  return text;
};

const serializeAssistantContentForResponse = (
  content: PlaygroundAssistantMessage["content"]
): Array<{ type: "output_text"; text: string } | { type: "refusal"; refusal: string }> => {
  if (typeof content === "string") {
    return content ? [{ type: "output_text", text: content }] : [];
  }

  if (!Array.isArray(content)) {
    return [];
  }

  const parts: Array<
    { type: "output_text"; text: string } | { type: "refusal"; refusal: string }
  > = [];

  for (const block of content) {
    if (block.type === "text") {
      if (block.text) {
        parts.push({ type: "output_text", text: block.text });
      }
      continue;
    }

    if (block.type === "refusal") {
      if (block.refusal) {
        parts.push({ type: "refusal", refusal: block.refusal });
      }
    }
  }

  return parts;
};

const serializeMessageContentForResponse = (
  message: Exclude<PlaygroundMessage, PlaygroundAssistantMessage>
) => {
  if (typeof message.content === "string") {
    return message.content;
  }

  if (!Array.isArray(message.content)) {
    return "";
  }

  const parts: Array<
    | { type: "input_text"; text: string }
    | { type: "input_image"; image_url: string }
    | {
        type: "input_file";
        filename?: string;
        file_data?: string;
        file_id?: string;
        file_url?: string;
      }
  > = [];

  for (const part of message.content) {
    if (part.type === "text") {
      parts.push({ type: "input_text", text: part.text });
      continue;
    }

    if (part.type === "image_url") {
      parts.push({
        type: "input_image",
        image_url: part.image_url.url,
      });
      continue;
    }

    if (!part.file_data && !part.file_id && !part.file_url) {
      continue;
    }

    const inputFilePart = pruneUndefined({
      type: "input_file",
      filename: optionalString(part.filename ?? ""),
      file_data: optionalString(part.file_data ?? ""),
      file_id: optionalString(part.file_id ?? ""),
      file_url: optionalString(part.file_url ?? ""),
    }) as {
      type: "input_file";
      filename?: string;
      file_data?: string;
      file_id?: string;
      file_url?: string;
    };

    parts.push(inputFilePart);
  }

  return parts;
};

const serializeMessagesForResponse = (
  messages: PlaygroundMessage[]
): ResponseInputItem[] => {
  return messages.flatMap((message): ResponseInputItem[] => {
    if (message.role === "assistant") {
      const items: ResponseInputItem[] = [];
      const content = serializeAssistantContentForResponse(message.content);
      if (content.length > 0) {
        items.push({
          type: "message",
          role: "assistant",
          content,
        });
      }
      return items.concat(message.tool_calls ?? []);
    }

    return [
      {
        type: "message",
        role: message.role,
        content: serializeMessageContentForResponse(message),
      },
    ];
  });
};

const appendAssistantDelta = (
  message: PlaygroundAssistantMessage,
  delta: Record<string, unknown>
): PlaygroundAssistantMessage => {
  let content = message.content;
  content = appendThinkingToAssistantContent(content, delta.thinking);
  content = appendThinkingToAssistantContent(content, delta.reasoning);
  content = appendThinkingToAssistantContent(content, delta.reasoning_content);
  content = appendThinkingToAssistantContent(content, delta.summary);
  content = mergeAssistantContent(content, normalizeAssistantContent(delta.content));

  if (typeof delta.refusal === "string") {
    content = appendAssistantContentBlock(content, {
      type: "refusal",
      refusal: delta.refusal,
    });
  }

  if (content === message.content) {
    return message;
  }

  return {
    ...message,
    content,
  };
};

const assistantHasTextContent = (
  content: PlaygroundAssistantMessage["content"]
) => {
  if (typeof content === "string") {
    return true;
  }

  return Array.isArray(content)
    ? content.some((block) => block.type === "text")
    : false;
};

const ROLES: PlaygroundRole[] = ["system", "developer", "user", "assistant"];

const useLocalStorage = <T,>({
  key,
  initialValue,
  serialize,
  deserialize,
}: {
  key: string;
  initialValue: T;
  serialize: (value: T) => string;
  deserialize: (value: string) => T;
}) => {
  const current = localStorage.getItem(key);
  if (current === null) {
    localStorage.setItem(key, serialize(initialValue));
  }
  const [value, setValue] = useState<T>(
    current ? deserialize(current) : initialValue
  );
  const save = useCallback(() => {
    localStorage.setItem(key, serialize(value));
  }, [key, value, serialize]);
  const reset = useCallback(() => {
    setValue(initialValue);
  }, [initialValue]);
  const reload = useCallback(() => {
    const item = localStorage.getItem(key);
    if (item) {
      setValue(deserialize(item));
    } else {
      setValue(initialValue);
    }
  }, [key, initialValue, deserialize]);
  return { value, setValue, save, reset, reload };
};

const useLocalStorageString = (key: string, initialValue: string) => {
  return useLocalStorage({
    key,
    initialValue,
    serialize: (value) => value,
    deserialize: (value) => value,
  });
};

interface ErrorBoundaryProps {
  fallback: React.ReactNode;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(_: Error): ErrorBoundaryState {
    // Update state so the next render will show the fallback UI.
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    // Example "componentStack":
    //   in ComponentThatThrows (created by App)
    //   in ErrorBoundary (created by App)
    //   in div (created by App)
    //   in App
    console.error(error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      // You can render any custom fallback UI
      return this.props.fallback;
    }

    return this.props.children;
  }
}

const ResizeableTextarea = (props: any) => {
  const textAreaRef = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => {
    if (textAreaRef.current && props.autoFocus) {
      textAreaRef.current.focus();
    }
  }, [textAreaRef, props.autoFocus]);
  useEffect(() => {
    if (textAreaRef.current) {
      const target = textAreaRef.current;
      target.style.height = "0px";
      const height = target.scrollHeight;
      target.style.height = `${height}px`;
    }
  });
  return <textarea ref={textAreaRef} rows={1} {...props} />;
};

const ContentArea = ({
  role, // TODO: should probably just be placeholder
  value,
  onChange,
  autoFocus = false,
}: {
  role: PlaygroundRole;
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
}) => {
  const [editing, setEditing] = useState(autoFocus || false);
  const { theme } = useTheme();
  return (
    <>
      {editing ? (
        <ResizeableTextarea
          value={value}
          onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => {
            onChange(e.target.value);
          }}
          placeholder={`Enter a ${role} message here.`}
          className="disabled:hidden block w-full text-left p-1 px-2 sm:p-2 whitespace-pre-wrap focus:ring-emerald-600 focus:ring-1 sm:focus:ring-2 border-none outline-none focus:border-none rounded-lg resize-none group-hover:bg-white dark:group-hover:bg-slate-900 focus:bg-white dark:focus:bg-slate-900 bg-transparent"
          autoFocus
          onBlur={() => {
            setEditing(false);
          }}
        />
      ) : (
        <button
          onClick={() => {
            setEditing(true);
          }}
          className="text-left p-1 px-2 sm:p-2 group-hover:bg-white dark:group-hover:bg-slate-900 rounded-lg cursor-text w-full"
        >
          {value ? (
            <Markdown
              remarkPlugins={[remarkGfm, remarkMath]}
              rehypePlugins={[rehypeKatex]}
              components={reactMarkdownComponents(
                theme === "dark" ? dark : light
              )}
              className="whitespace-pre-wrap overflow-x-auto flex flex-col gap-2"
            >
              {value}
            </Markdown>
          ) : (
            <div className="text-slate-400 dark:text-slate-500">
              {`Enter a ${role} message here.`}
            </div>
          )}
        </button>
      )}
    </>
  );
};

const AssistantThinkingBlockView = ({
  block,
}: {
  block: AssistantThinkingContentBlock;
}) => {
  const { theme } = useTheme();

  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2 dark:border-amber-900/60 dark:bg-amber-950/20">
      <div className="pb-1 text-xs font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400">
        Thinking
      </div>
      <Markdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={reactMarkdownComponents(theme === "dark" ? dark : light)}
        className="whitespace-pre-wrap overflow-x-auto flex flex-col gap-2 text-sm text-amber-950 dark:text-amber-100"
      >
        {block.thinking}
      </Markdown>
    </div>
  );
};

const AssistantContentBlockView = ({
  role,
  block,
  onChange,
}: {
  role: PlaygroundRole;
  block: AssistantContentBlock;
  onChange: (value: AssistantContentBlock) => void;
}) => {
  if (block.type === "text") {
    return (
      <ContentArea
        role={role}
        value={block.text}
        onChange={(value) => onChange({ ...block, text: value })}
      />
    );
  }

  if (block.type === "refusal") {
    return (
      <ContentArea
        role={role}
        value={block.refusal}
        onChange={(value) => onChange({ ...block, refusal: value })}
      />
    );
  }

  return <AssistantThinkingBlockView block={block} />;
};

const ImageEdit = ({
  url,
  setUrl,
  deleteImage,
}: {
  url: string;
  setUrl: (url: string) => void;
  deleteImage: () => void;
}) => {
  const [editing, setEditing] = useState(url === "");
  useEffect(() => {
    document.onpaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (!items) return;
      for (const index in items) {
        const item = items[index];
        if (item.kind === "file") {
          const blob = item.getAsFile();
          const reader = new FileReader();
          reader.onload = function (event) {
            setUrl(event.target?.result as string);
            setEditing(false);
          }; // data url!
          if (blob) {
            reader.readAsDataURL(blob);
          }
        }
      }
    };
  }, [url, setUrl]);
  useEffect(() => {
    if (url === "") {
      setEditing(true);
    }
  }, [url, setEditing]);
  return (
    <>
      {!editing ? (
        <div className="w-full h-full relative px-2 group">
          <div className="absolute top-0 right-0 px-2 group-hover:opacity-100 opacity-20">
            <button
              className="text-white z-50 bg-black p-4"
              onClick={() => {
                setEditing(true);
                // setUrl("");
              }}
            >
              <Pencil className="w-5 h-5" />
            </button>
            <button
              className="text-white z-50 bg-black p-4"
              onClick={() => {
                deleteImage();
              }}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt="" className="max-h-[35rem]"/>
        </div>
      ) : (
        <div className="flex items-center">
          {/* url input */}
          <input
            type="text"
            className="w-full p-1 sm:p-2 focus:ring-emerald-600 focus:ring-1 sm:focus:ring-2 rounded-lg border border-slate-200 focus:border-slate-200 dark:border-slate-700 dark:focus:border-slate-700 dark:bg-slate-900"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="Enter image URL or paste image here."
            autoFocus={true}
          />
          {/* file input */}
          <label className="p-2 cursor-pointer">
            <Paperclip className="w-5 h-5 text-slate-600 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-300" />
            <input
              type="file"
              hidden={true}
              onChange={(e) => {
                const file = e.target.files?.[0];
                // check file is (png, jpg, jpeg, webp, or gif)
                const validImageTypes = [
                  "image/png",
                  "image/jpeg",
                  "image/jpg",
                  "image/webp",
                  "image/gif",
                ];
                if (file && validImageTypes.includes(file.type)) {
                  // create base64 data url
                  const reader = new FileReader();
                  reader.onload = function (event) {
                    setUrl(event.target?.result as string);
                    setEditing(false);
                  };
                  reader.readAsDataURL(file);
                }
              }}
            />
          </label>
          {url && (
            <button
              onClick={() => {
                setEditing(false);
              }}
              className="p-2 dark:text-slate-400 dark:hover:text-slate-300"
            >
              <Check className="w-5 h-5" />
            </button>
          )}
          {/* delete button */}
          <button
            onClick={() => {
              deleteImage();
            }}
            className="p-2 dark:text-slate-400 dark:hover:text-slate-300"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      )}
    </>
  );
};

const getAudioPreviewUrl = (file: PlaygroundUserFileContentBlock) => {
  if (file.file_url) {
    return file.file_url;
  }

  if (file.file_data?.startsWith("data:")) {
    return file.file_data;
  }

  if (file.file_data && file.mime_type?.startsWith("audio/")) {
    return `data:${file.mime_type};base64,${file.file_data}`;
  }

  return "";
};

const AudioFileEdit = ({
  file,
  setFile,
  deleteFile,
}: {
  file: PlaygroundUserFileContentBlock;
  setFile: (file: PlaygroundUserFileContentBlock) => void;
  deleteFile: () => void;
}) => {
  const [editing, setEditing] = useState(false);
  const [source, setSource] = useState<"file_data" | "file_url" | "file_id">(
    file.file_id ? "file_id" : file.file_url ? "file_url" : "file_data"
  );
  const audioUrl = getAudioPreviewUrl(file);
  const label = file.filename || file.file_id || file.file_url || "Audio file";

  useEffect(() => {
    if (!file.file_data && !file.file_url && !file.file_id) {
      setEditing(true);
    }
  }, [file.file_data, file.file_url, file.file_id]);

  return (
    <>
      {!editing ? (
        <div className="w-full relative px-2 group">
          <div className="absolute top-0 right-0 px-2 group-hover:opacity-100 opacity-20">
            <button
              className="text-white z-50 bg-black p-4"
              onClick={() => setEditing(true)}
            >
              <Pencil className="w-5 h-5" />
            </button>
            <button
              className="text-white z-50 bg-black p-4"
              onClick={deleteFile}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="flex flex-col gap-2 p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
            <div className="flex items-center gap-2 font-bold text-sm">
              <FileAudio className="w-5 h-5" />
              <span className="break-all">{label}</span>
            </div>
            {audioUrl && (
              <audio controls src={audioUrl} className="w-full" />
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <select
            value={source}
            onChange={(e) => setSource(e.target.value as typeof source)}
            className="w-full p-1 sm:p-2 focus:ring-emerald-600 focus:ring-1 sm:focus:ring-2 rounded-lg border border-slate-200 focus:border-slate-200 dark:border-slate-700 dark:focus:border-slate-700 dark:bg-slate-900"
          >
            <option value="file_data">Local audio file</option>
            <option value="file_url">Audio URL</option>
            <option value="file_id">File ID</option>
          </select>
          {source === "file_data" && (
            <div className="flex items-center gap-2">
              <label className="p-2 cursor-pointer rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700">
                <Paperclip className="w-5 h-5 text-slate-600 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-300" />
                <input
                  type="file"
                  accept="audio/*,.aac,.flac,.m4a,.mp3,.ogg,.wav,.webm"
                  hidden={true}
                  onChange={(e) => {
                    const selectedFile = e.target.files?.[0];
                    if (!selectedFile) {
                      return;
                    }

                    const reader = new FileReader();
                    reader.onload = function (event) {
                      const dataUrl = event.target?.result as string;
                      setFile({
                        type: "input_file",
                        filename: selectedFile.name,
                        file_data: dataUrl,
                        mime_type: selectedFile.type || "audio/mpeg",
                      });
                      setEditing(false);
                    };
                    reader.readAsDataURL(selectedFile);
                  }}
                />
              </label>
              <span className="text-sm text-slate-500 dark:text-slate-400 break-all">
                {file.filename || "Choose audio file"}
              </span>
            </div>
          )}
          {source === "file_url" && (
            <input
              type="url"
              className="w-full p-1 sm:p-2 focus:ring-emerald-600 focus:ring-1 sm:focus:ring-2 rounded-lg border border-slate-200 focus:border-slate-200 dark:border-slate-700 dark:focus:border-slate-700 dark:bg-slate-900"
              value={file.file_url ?? ""}
              onChange={(e) =>
                setFile({
                  type: "input_file",
                  file_url: e.target.value,
                  filename: file.filename,
                })
              }
              placeholder="https://example.com/audio.mp3"
              autoFocus={true}
            />
          )}
          {source === "file_id" && (
            <input
              type="text"
              className="w-full p-1 sm:p-2 focus:ring-emerald-600 focus:ring-1 sm:focus:ring-2 rounded-lg border border-slate-200 focus:border-slate-200 dark:border-slate-700 dark:focus:border-slate-700 dark:bg-slate-900"
              value={file.file_id ?? ""}
              onChange={(e) =>
                setFile({
                  type: "input_file",
                  file_id: e.target.value,
                  filename: file.filename,
                })
              }
              placeholder="file_..."
              autoFocus={true}
            />
          )}
          <div className="flex">
            {(file.file_data || file.file_url || file.file_id) && (
              <button
                onClick={() => setEditing(false)}
                className="p-2 dark:text-slate-400 dark:hover:text-slate-300"
              >
                <Check className="w-5 h-5" />
              </button>
            )}
            <button
              onClick={deleteFile}
              className="p-2 dark:text-slate-400 dark:hover:text-slate-300"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}
    </>
  );
};

const ChatMessage = ({
  message,
  setMessage,
  deleteMessage,
}: {
  message: PlaygroundMessage;
  setMessage: (message: PlaygroundMessage) => void;
  deleteMessage: () => void;
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const { theme } = useTheme();
  return (
    <div
      ref={rootRef}
      className="flex flex-col sm:flex-row w-full gap-1 sm:gap-2 group hover:bg-slate-200 dark:hover:bg-slate-800 p-1 py-2 sm:p-4 rounded-lg items-baseline grow flex-1"
    >
      <div className="w-full sm:w-28 flex justify-between pr-1">
        <button
          onClick={() => {
            const newMessage = { ...message };
            newMessage.role =
              ROLES[(ROLES.indexOf(newMessage.role) + 1) % ROLES.length];
            setMessage(newMessage);
          }}
          title="Change role"
          className="uppercase font-bold text-left group-hover:bg-slate-300 dark:group-hover:bg-slate-700 p-1 px-2 sm:p-2 rounded-lg text-sm"
        >
          {message.role}
        </button>
        <button
          onClick={deleteMessage}
          className="block sm:hidden"
          title="Delete message"
        >
          <MinusCircle className="w-5 h-5 text-slate-400 dark:text-slate-600 hover:text-slate-600 dark:hover:text-slate-400" />
        </button>
      </div>
      <span className="flex-1 w-full sm:w-auto h-full min-h-fit overflow-x-auto p-1">
        <div className="flex flex-col w-full flex-1">
          {/* simple text content */}
          {typeof message.content === "string" && (
            <ContentArea
              role={message.role}
              value={message.content}
              onChange={(value) => {
                const newMessage = { ...message, content: value };
                setMessage(newMessage);
              }}
              autoFocus={message.role === "user" && message.content === ""}
            />
          )}

          {message.role === "assistant" &&
            Array.isArray(message.content) && (
              <ul className="flex flex-col w-full gap-3">
                {message.content.map((block, index) => (
                  <li key={index}>
                    <AssistantContentBlockView
                      role={message.role}
                      block={block}
                      onChange={(value) => {
                        if (!Array.isArray(message.content)) return;
                        const nextContent = message.content.map((item, idx) =>
                          idx === index ? value : item
                        );
                        setMessage({
                          ...message,
                          content: collapseAssistantContent(nextContent),
                        });
                      }}
                    />
                  </li>
                ))}
              </ul>
            )}

          {/* tools */}
          {message.role === "assistant" &&
            message.tool_calls &&
            message.tool_calls.length > 0 && (
              <ul className="flex flex-col gap-4 py-2">
                {message.tool_calls.map((toolCall, index) => (
                  <li
                    key={index}
                    className="flex flex-col ring ring-slate-200 rounded-lg group-hover:ring-slate-300 dark:group-hover:ring-slate-600 dark:ring-slate-700 bg-white dark:bg-slate-900 focus-within:group-hover:ring-emerald-600 focus-within:ring-emerald-600 focus-within:ring-1 sm:focus-within:ring-2 overflow-hidden dark:focus-within:ring-emerald-600 dark:group-hover:focus-within:ring-emerald-600"
                  >
                    <div className="flex justify-between gap-2 bg-slate-10 border-b border-slate-300 dark:border-slate-700">
                      <input
                        type="text"
                        placeholder="Enter selected tool name here."
                        className="pl-2 p-1 bg-transparent border-none focus:border-none focus:ring-0 flex-1"
                        value={toolCall.name}
                        onChange={(e) => {
                          const newMessage = {
                            ...message,
                            tool_calls: message.tool_calls?.map((t, idx) =>
                              idx === index
                                ? {
                                    ...t,
                                    name: e.target.value,
                                  }
                                : t
                            ),
                          };
                          setMessage(newMessage);
                        }}
                        autoFocus={toolCall.name === ""}
                      />
                      <button
                        title="Delete tool call"
                        onClick={() => {
                          const newMessage = {
                            ...message,
                            tool_calls: message.tool_calls?.filter(
                              (t, idx) => idx !== index
                            ),
                          };
                          setMessage(newMessage);
                        }}
                        className="p-2"
                      >
                        <X className="w-5 h-5 text-slate-400 sm:text-slate-400 hover:text-slate-600 group-hover:text-slate-600 dark:hover:text-slate-400 dark:group-hover:text-slate-400" />
                      </button>
                    </div>
                    <CodeMirror
                      basicSetup={{
                        lineNumbers: false,
                        foldGutter: false,
                        highlightActiveLine: false,
                        highlightSelectionMatches: false,
                      }}
                      className="bg-white dark:bg-slate-800 border border-transparent bg-transparent text-base"
                      extensions={[json()]}
                      placeholder="Enter selected tool call arguments here."
                      value={toolCall.arguments}
                      theme={theme === "dark" ? "dark" : "light"}
                      onChange={(value) => {
                        const newMessage = {
                          ...message,
                          tool_calls: message.tool_calls?.map((t, idx) =>
                            idx === index
                              ? {
                                  ...t,
                                  arguments: value,
                                }
                              : t
                          ),
                        };
                        setMessage(newMessage);
                      }}
                    />
                  </li>
                ))}
              </ul>
            )}
          {message.role === "assistant" && (
            <div className="py-1 flex">
              {!assistantHasTextContent(message.content) && (
                <button
                  title="Add text content"
                  className="p-2 rounded-lg hover:bg-slate-300 dark:hover:bg-slate-600 flex items-center justify-center font-bold text-slate-400 dark:text-slate-600 sm:text-transparent dark:sm:text-transparent group-hover:text-slate-800 dark:group-hover:text-slate-400"
                  onClick={() => {
                    setMessage({
                      ...message,
                      content: appendAssistantContentBlock(message.content, {
                        type: "text",
                        text: "",
                      }),
                    });
                  }}
                >
                  <Type className="w-5 h-5" />
                </button>
              )}
              <button
                title="Add tool call"
                className="p-2 rounded-lg hover:bg-slate-300 dark:hover:bg-slate-600 flex items-center justify-center font-bold text-slate-400 dark:text-slate-600 sm:text-transparent dark:sm:text-transparent group-hover:text-slate-800 dark:group-hover:text-slate-400"
                onClick={() => {
                  const newMessage = {
                    ...message,
                    tool_calls: (message.tool_calls || []).concat([
                      {
                        call_id: `call_${message.tool_calls?.length || 0}`,
                        type: "function_call",
                        name: "",
                        arguments: "",
                        status: "completed",
                      },
                    ]),
                  };
                  setMessage(newMessage);
                }}
              >
                <Wrench className="w-5 h-5" />
              </button>
            </div>
          )}

          {/* multi-content */}
          {message.role === "user" &&
            message.content &&
            Array.isArray(message.content) && (
              <ul className="flex flex-col w-full gap-4">
                {message.content.map((item, index) => (
                  <li key={index}>
                    {item.type === "text" ? (
                      <ContentArea
                        role={message.role}
                        value={item.text}
                        onChange={(value) => {
                          if (!Array.isArray(message.content)) return;
                          const newMessage = {
                            ...message,
                            content: message.content.map((c, idx) =>
                              idx === index ? { ...c, text: value } : c
                            ),
                          };
                          setMessage(newMessage);
                        }}
                      />
                    ) : item.type === "image_url" ? (
                      <>
                        <ImageEdit
                          url={item.image_url.url}
                          setUrl={(url: string) => {
                            if (!Array.isArray(message.content)) return;
                            const newMessage = {
                              ...message,
                              content: message.content.map((c, idx) =>
                                idx === index ? { ...c, image_url: { url } } : c
                              ),
                            };
                            setMessage(newMessage);
                          }}
                          deleteImage={() => {
                            if (!Array.isArray(message.content)) return;
                            const newMessage = {
                              ...message,
                              content: message.content.filter(
                                (c, idx) => idx !== index
                              ),
                            };
                            setMessage(newMessage);
                          }}
                        />
                      </>
                    ) : (
                      <AudioFileEdit
                        file={item}
                        setFile={(file) => {
                          if (!Array.isArray(message.content)) return;
                          const newMessage = {
                            ...message,
                            content: message.content.map((c, idx) =>
                              idx === index ? file : c
                            ),
                          };
                          setMessage(newMessage);
                        }}
                        deleteFile={() => {
                          if (!Array.isArray(message.content)) return;
                          const newMessage = {
                            ...message,
                            content: message.content.filter(
                              (c, idx) => idx !== index
                            ),
                          };
                          setMessage(newMessage);
                        }}
                      />
                    )}
                  </li>
                ))}
              </ul>
            )}
          {message.role === "user" && (
            <div className="flex py-1">
              {(typeof message.content === "string" ||
                !(
                  Array.isArray(message.content) &&
                  message.content.find((c) => c.type === "image_url")
                )) && (
                <button
                  title="Add image content"
                  className="p-2 rounded-lg hover:bg-slate-300 dark:hover:bg-slate-600 flex items-center justify-center font-bold text-slate-400 dark:text-slate-600 sm:text-transparent dark:sm:text-transparent group-hover:text-slate-800 dark:group-hover:text-slate-400"
                  onClick={() => {
                    const newMessage = {
                      ...message,
                      content: Array.isArray(message.content)
                        ? message.content.concat([
                            {
                              type: "image_url" as const,
                              image_url: { url: "" },
                            },
                          ])
                        : [
                            {
                              type: "text" as const,
                              text:
                                typeof message.content === "string"
                                  ? message.content
                                  : "",
                            },
                            {
                              type: "image_url" as const,
                              image_url: { url: "" },
                            },
                          ],
                    };
                    setMessage(newMessage);
                  }}
                >
                  {/* eslint-disable-next-line jsx-a11y/alt-text */}
                  <Image className="w-5 h-5" />
                </button>
              )}
              <button
                title="Add audio input"
                className="p-2 rounded-lg hover:bg-slate-300 dark:hover:bg-slate-600 flex items-center justify-center font-bold text-slate-400 dark:text-slate-600 sm:text-transparent dark:sm:text-transparent group-hover:text-slate-800 dark:group-hover:text-slate-400"
                onClick={() => {
                  const newMessage = {
                    ...message,
                    content: Array.isArray(message.content)
                      ? message.content.concat([
                          {
                            type: "input_file" as const,
                            filename: "",
                          },
                        ])
                      : [
                          {
                            type: "text" as const,
                            text:
                              typeof message.content === "string"
                                ? message.content
                                : "",
                          },
                          {
                            type: "input_file" as const,
                            filename: "",
                          },
                        ],
                  };
                  setMessage(newMessage);
                }}
              >
                <FileAudio className="w-5 h-5" />
              </button>
            </div>
          )}
        </div>
      </span>
      <button onClick={deleteMessage} className="w-4 hidden sm:block">
        <MinusCircle className="w-4 h-4 text-transparent group-hover:text-slate-600 dark:group-hover:text-slate-400 hover:group-hover:text-slate-800 dark:hover:group-hover:text-slate-200" />
      </button>
    </div>
  );
};

const CopyButton = ({ value }: { value: string | (() => string) }) => {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (copied) {
      const timeout = setTimeout(() => {
        setCopied(false);
      }, 1000);
      return () => clearTimeout(timeout);
    }
  }, [copied]);
  return (
    <button
      className="focus:outline-none"
      onClick={async () => {
        setCopied(true);
        await copyToClipboard(typeof value === "function" ? value() : value);
      }}
      title="Copy to clipboard"
    >
      {copied ? (
        <ClipboardCheck className="w-5 h-5" />
      ) : (
        <Clipboard className="w-5 h-5 text-slate-500 hover:text-slate-800 dark:hover:text-slate-400" />
      )}
    </button>
  );
};

const SettingsDialog = ({
  settingsOpen,
  setSettingsOpen,
}: {
  settingsOpen: boolean;
  setSettingsOpen: (settingsOpen: boolean) => void;
}) => {
  const apiKey = useLocalStorageString("apiKey", "");
  const baseURL = useLocalStorageString("baseURL", "");

  const baseURLRef = useRef<HTMLInputElement | null>(null);

  return (
    <Dialog
      open={settingsOpen}
      onClose={() => setSettingsOpen(false)}
      className="relative z-50"
      initialFocus={baseURLRef}
    >
      <div className="fixed inset-0 bg-black/30" aria-hidden="true" />
      <div className="fixed inset-0 flex w-screen items-start sm:items-center justify-center p-0 sm:p-4 max-h-dvh">
        <Dialog.Panel className="shadow-xl rounded-b-lg sm:rounded-lg p-4 border max-w-none sm:max-w-xl w-full gap-2 bg-white dark:bg-slate-900 max-h-full flex flex-col">
          <div>
            <div className="w-full flex justify-between">
              <Dialog.Title className="font-bold text-lg">
                Settings
              </Dialog.Title>
              <button
                className="focus:outline-none text-slate-600 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-400"
                onClick={() => setSettingsOpen(false)}
              >
                <X className="w-5 h-5 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-400" />
              </button>
            </div>
            <Dialog.Description className="text-slate-500 dark:text-slate-400">
              Configure settings for the chat playground.
            </Dialog.Description>
          </div>

          <div className="flex flex-col gap-4 py-4 pb-8">
            {/* base url */}
            <div className="w-full">
              <label
                htmlFor="base-url"
                className="text-slate-800 dark:text-slate-400 text-sm font-bold"
              >
                Base URL
              </label>
              <input
                value={baseURL.value}
                onChange={(e) => baseURL.setValue(e.target.value)}
                type="url"
                className="w-full p-1 sm:p-2 focus:ring-emerald-600 focus:ring-1 sm:focus:ring-2 rounded-lg border border-slate-200 focus:border-slate-200 dark:border-slate-700 dark:focus:border-slate-700 dark:bg-slate-900"
                placeholder="Enter the base URL for the server or leave blank for OpenAI"
                ref={baseURLRef}
              />
            </div>
            {/* api key */}
            <div className="w-full">
              <label
                htmlFor="api-key"
                className="text-slate-800 dark:text-slate-400 text-sm font-bold"
              >
                API Key
              </label>
              <input
                value={apiKey.value}
                onChange={(e) => apiKey.setValue(e.target.value)}
                type="password"
                className="w-full p-1 sm:p-2 focus:ring-emerald-600 focus:ring-1 sm:focus:ring-2 rounded-lg border border-slate-200 focus:border-slate-200 dark:border-slate-700 dark:focus:border-slate-700 dark:bg-slate-900"
                placeholder="Enter the API key for the OpenAI API"
              />
            </div>
          </div>
          <button
            className="px-4 py-2 w-full sm:w-auto rounded-lg font-bold bg-emerald-600 hover:bg-emerald-700 dark:hover:bg-emerald-500 text-white focus:outline-none"
            onClick={() => {
              apiKey.save();
              baseURL.save();
              setSettingsOpen(false);
            }}
          >
            Save
          </button>
        </Dialog.Panel>
      </div>
    </Dialog>
  );
};

const FIELD_CLASS =
  "w-full p-1 sm:p-2 focus:ring-emerald-600 focus:ring-1 sm:focus:ring-2 rounded-lg border border-slate-200 focus:border-slate-200 dark:border-slate-700 dark:focus:border-slate-700 dark:bg-slate-900";

const CHECKBOX_CLASS =
  "p-1 sm:p-2 focus:ring-emerald-600 text-emerald-600 rounded-lg border border-slate-200 dark:border-slate-700 dark:bg-slate-700 dark:checked:bg-emerald-600";

const CODEMIRROR_BASIC_SETUP = {
  lineNumbers: false,
  foldGutter: false,
  highlightActiveLine: false,
  highlightSelectionMatches: false,
};

const ParameterSection = ({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) => {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-slate-800 dark:text-slate-400 text-sm font-bold uppercase tracking-wide">
        {title}
      </h2>
      {children}
    </section>
  );
};

const TextInput = ({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  inputRef,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
  inputRef?: React.Ref<HTMLInputElement>;
}) => {
  const id = useId();

  return (
    <div className="w-full flex flex-col gap-2">
      <label
        htmlFor={id}
        className="text-slate-800 dark:text-slate-400 text-sm font-bold"
      >
        {label}
      </label>
      <input
        id={id}
        ref={inputRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        type={type}
        className={FIELD_CLASS}
        placeholder={placeholder}
      />
    </div>
  );
};

const NumberInput = ({
  label,
  value,
  onChange,
  placeholder,
  step = "any",
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  placeholder?: string;
  step?: string;
}) => {
  const id = useId();

  return (
    <div className="w-full flex flex-col gap-2">
      <label
        htmlFor={id}
        className="text-slate-800 dark:text-slate-400 text-sm font-bold"
      >
        {label}
      </label>
      <input
        id={id}
        value={Number.isFinite(value) ? value : ""}
        onChange={(e) =>
          onChange(e.target.value === "" ? NaN : Number(e.target.value))
        }
        type="number"
        step={step}
        className={FIELD_CLASS}
        placeholder={placeholder}
      />
    </div>
  );
};

const SelectInput = ({
  label,
  value,
  onChange,
  options,
  selectRef,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { label: string; value: string }[];
  selectRef?: React.Ref<HTMLSelectElement>;
}) => {
  const id = useId();

  return (
    <div className="w-full flex flex-col gap-2">
      <label
        htmlFor={id}
        className="text-slate-800 dark:text-slate-400 text-sm font-bold"
      >
        {label}
      </label>
      <select
        id={id}
        ref={selectRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={FIELD_CLASS}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
};

const BooleanSelect = ({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean | null;
  onChange: (value: boolean | null) => void;
}) => {
  return (
    <SelectInput
      label={label}
      value={value === null ? "" : value ? "true" : "false"}
      onChange={(nextValue) => {
        if (nextValue === "") {
          onChange(null);
          return;
        }

        onChange(nextValue === "true");
      }}
      options={[
        { label: "API default", value: "" },
        { label: "True", value: "true" },
        { label: "False", value: "false" },
      ]}
    />
  );
};

const CheckboxInput = ({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) => {
  const id = useId();

  return (
    <div className="w-full flex flex-col gap-2">
      <label
        htmlFor={id}
        className="text-slate-800 dark:text-slate-400 text-sm font-bold"
      >
        {label}
      </label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          type="checkbox"
          className={CHECKBOX_CLASS}
        />
        <label htmlFor={id} className="text-sm">
          Enabled
        </label>
      </div>
    </div>
  );
};

const TextareaInput = ({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) => {
  const id = useId();

  return (
    <div className="w-full flex flex-col gap-2">
      <label
        htmlFor={id}
        className="text-slate-800 dark:text-slate-400 text-sm font-bold"
      >
        {label}
      </label>
      <ResizeableTextarea
        id={id}
        value={value}
        onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) =>
          onChange(e.target.value)
        }
        className={`${FIELD_CLASS} resize-none`}
        placeholder={placeholder}
      />
    </div>
  );
};

const JsonInput = ({
  label,
  value,
  onChange,
  placeholder,
  theme,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  theme?: string;
}) => {
  return (
    <div className="w-full flex flex-col gap-2">
      <label className="text-slate-800 dark:text-slate-400 text-sm font-bold">
        {label}
      </label>
      <code className="whitespace-pre-wrap w-full rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700">
        <CodeMirror
          basicSetup={CODEMIRROR_BASIC_SETUP}
          className="rounded-lg p-0 bg-white dark:bg-slate-900 text-base"
          extensions={[json()]}
          value={value}
          placeholder={placeholder}
          theme={theme === "dark" ? "dark" : "light"}
          onChange={onChange}
        />
      </code>
    </div>
  );
};

const ResponsesParameterForm = ({
  settings,
  setSettings,
  onSave,
  modelRef,
}: {
  settings: Settings;
  setSettings: (settings: Settings) => void;
  onSave?: () => void;
  modelRef?: React.Ref<HTMLInputElement>;
}) => {
  const [draft, setDraft] = useState(settings);
  const { theme } = useTheme();
  const dirty = JSON.stringify(draft) !== JSON.stringify(settings);
  const updateDraft = <K extends keyof Settings>(
    key: K,
    value: Settings[K]
  ) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const save = () => {
    setSettings(normalizeSettings(draft));
    onSave?.();
  };

  return (
    <div className="w-full h-full p-4 gap-2 flex flex-col">
      <div>
        <div className="flex justify-between">
          <div className="font-bold text-lg">Parameters</div>
        </div>
        <p className="text-slate-500 dark:text-slate-400">
          Configure Responses API create parameters.
        </p>
      </div>
      <div className="flex flex-col gap-6 py-4 overflow-y-auto px-2 -mx-2">
        <ParameterSection title="Core">
          <TextInput
            label="model"
            value={draft.model}
            onChange={(value) => updateDraft("model", value)}
            placeholder="gpt-5.5"
            inputRef={modelRef}
          />
          <TextareaInput
            label="instructions"
            value={draft.instructions}
            onChange={(value) => updateDraft("instructions", value)}
            placeholder="Developer instructions for the response."
          />
          <TextInput
            label="conversation"
            value={draft.conversation}
            onChange={(value) => updateDraft("conversation", value)}
            placeholder="conv_... or { &quot;id&quot;: &quot;conv_...&quot; }"
          />
          <TextInput
            label="previous_response_id"
            value={draft.previousResponseId}
            onChange={(value) => updateDraft("previousResponseId", value)}
            placeholder="resp_..."
          />
          <JsonInput
            label="prompt"
            value={draft.prompt}
            onChange={(value) => updateDraft("prompt", value)}
            placeholder='{ "id": "pmpt_...", "variables": {} }'
            theme={theme}
          />
          <JsonInput
            label="metadata"
            value={draft.metadata}
            onChange={(value) => updateDraft("metadata", value)}
            placeholder='{ "key": "value" }'
            theme={theme}
          />
        </ParameterSection>

        <ParameterSection title="Include">
          <div className="flex flex-col gap-2">
            {RESPONSE_INCLUDE_OPTIONS.map((option) => {
              const id = `include-${option}`;
              return (
                <label
                  key={option}
                  htmlFor={id}
                  className="flex items-start gap-2 text-sm break-all"
                >
                  <input
                    id={id}
                    type="checkbox"
                    className={`${CHECKBOX_CLASS} mt-0.5`}
                    checked={draft.include.includes(option)}
                    onChange={(e) => {
                      updateDraft(
                        "include",
                        e.target.checked
                          ? [...draft.include, option]
                          : draft.include.filter((entry) => entry !== option)
                      );
                    }}
                  />
                  <span>{option}</span>
                </label>
              );
            })}
          </div>
        </ParameterSection>

        <ParameterSection title="Generation">
          <NumberInput
            label="temperature"
            value={draft.temperature}
            onChange={(value) => updateDraft("temperature", value)}
            placeholder="1"
          />
          <NumberInput
            label="top_p"
            value={draft.topP}
            onChange={(value) => updateDraft("topP", value)}
            placeholder="1"
          />
          <NumberInput
            label="top_logprobs"
            value={draft.topLogprobs}
            onChange={(value) => updateDraft("topLogprobs", value)}
            placeholder="-1 uses API default"
            step="1"
          />
          <NumberInput
            label="max_output_tokens"
            value={draft.maxOutputTokens}
            onChange={(value) => updateDraft("maxOutputTokens", value)}
            placeholder="-1 uses API default"
            step="1"
          />
          <NumberInput
            label="max_tool_calls"
            value={draft.maxToolCalls}
            onChange={(value) => updateDraft("maxToolCalls", value)}
            placeholder="-1 uses API default"
            step="1"
          />
          <SelectInput
            label="truncation"
            value={draft.truncation}
            onChange={(value) => updateDraft("truncation", value)}
            options={[
              { label: "API default", value: "" },
              { label: "auto", value: "auto" },
              { label: "disabled", value: "disabled" },
            ]}
          />
        </ParameterSection>

        <ParameterSection title="Execution">
          <CheckboxInput
            label="stream"
            checked={draft.stream}
            onChange={(value) => updateDraft("stream", value)}
          />
          <BooleanSelect
            label="background"
            value={draft.background}
            onChange={(value) => updateDraft("background", value)}
          />
          <BooleanSelect
            label="store"
            value={draft.store}
            onChange={(value) => updateDraft("store", value)}
          />
          <BooleanSelect
            label="parallel_tool_calls"
            value={draft.parallelToolCalls}
            onChange={(value) => updateDraft("parallelToolCalls", value)}
          />
          <BooleanSelect
            label="stream_options.include_obfuscation"
            value={draft.streamIncludeObfuscation}
            onChange={(value) => updateDraft("streamIncludeObfuscation", value)}
          />
          <SelectInput
            label="service_tier"
            value={draft.serviceTier}
            onChange={(value) => updateDraft("serviceTier", value)}
            options={[
              { label: "API default", value: "" },
              { label: "auto", value: "auto" },
              { label: "default", value: "default" },
              { label: "flex", value: "flex" },
              { label: "scale", value: "scale" },
              { label: "priority", value: "priority" },
            ]}
          />
          <TextInput
            label="safety_identifier"
            value={draft.safetyIdentifier}
            onChange={(value) => updateDraft("safetyIdentifier", value)}
            placeholder="End-user safety identifier"
          />
          <TextInput
            label="user"
            value={draft.user}
            onChange={(value) => updateDraft("user", value)}
            placeholder="Deprecated"
          />
        </ParameterSection>

        <ParameterSection title="Prompt Cache">
          <TextInput
            label="prompt_cache_key"
            value={draft.promptCacheKey}
            onChange={(value) => updateDraft("promptCacheKey", value)}
            placeholder="Stable cache key"
          />
          <SelectInput
            label="prompt_cache_retention"
            value={draft.promptCacheRetention}
            onChange={(value) => updateDraft("promptCacheRetention", value)}
            options={[
              { label: "API default", value: "" },
              { label: "in-memory", value: "in-memory" },
              { label: "24h", value: "24h" },
            ]}
          />
        </ParameterSection>

        <ParameterSection title="Reasoning">
          <SelectInput
            label="reasoning.effort"
            value={draft.reasoningEffort}
            onChange={(value) => updateDraft("reasoningEffort", value)}
            options={[
              { label: "API default", value: "" },
              { label: "none", value: "none" },
              { label: "minimal", value: "minimal" },
              { label: "low", value: "low" },
              { label: "medium", value: "medium" },
              { label: "high", value: "high" },
              { label: "xhigh", value: "xhigh" },
            ]}
          />
          <SelectInput
            label="reasoning.summary"
            value={draft.reasoningSummary}
            onChange={(value) => updateDraft("reasoningSummary", value)}
            options={[
              { label: "API default", value: "" },
              { label: "auto", value: "auto" },
              { label: "concise", value: "concise" },
              { label: "detailed", value: "detailed" },
            ]}
          />
          <SelectInput
            label="reasoning.generate_summary"
            value={draft.reasoningGenerateSummary}
            onChange={(value) => updateDraft("reasoningGenerateSummary", value)}
            options={[
              { label: "API default", value: "" },
              { label: "auto", value: "auto" },
              { label: "concise", value: "concise" },
              { label: "detailed", value: "detailed" },
            ]}
          />
        </ParameterSection>

        <ParameterSection title="Text">
          <SelectInput
            label="text.format.type"
            value={draft.textFormat}
            onChange={(value) =>
              updateDraft("textFormat", value as Settings["textFormat"])
            }
            options={[
              { label: "text", value: "text" },
              { label: "json_object", value: "json_object" },
              { label: "json_schema", value: "json_schema" },
            ]}
          />
          <SelectInput
            label="text.verbosity"
            value={draft.textVerbosity}
            onChange={(value) => updateDraft("textVerbosity", value)}
            options={[
              { label: "API default", value: "" },
              { label: "low", value: "low" },
              { label: "medium", value: "medium" },
              { label: "high", value: "high" },
            ]}
          />
          {draft.textFormat === "json_schema" && (
            <>
              <TextInput
                label="text.format.name"
                value={draft.textJsonSchemaName}
                onChange={(value) => updateDraft("textJsonSchemaName", value)}
                placeholder="response"
              />
              <TextareaInput
                label="text.format.description"
                value={draft.textJsonSchemaDescription}
                onChange={(value) =>
                  updateDraft("textJsonSchemaDescription", value)
                }
                placeholder="Schema description"
              />
              <BooleanSelect
                label="text.format.strict"
                value={draft.textJsonSchemaStrict}
                onChange={(value) => updateDraft("textJsonSchemaStrict", value)}
              />
              <JsonInput
                label="text.format.schema"
                value={draft.textJsonSchema}
                onChange={(value) => updateDraft("textJsonSchema", value)}
                placeholder='{ "type": "object", "properties": {} }'
                theme={theme}
              />
            </>
          )}
        </ParameterSection>

        <ParameterSection title="Context Management">
          <JsonInput
            label="context_management"
            value={draft.contextManagement}
            onChange={(value) => updateDraft("contextManagement", value)}
            placeholder='[{ "type": "compaction", "compact_threshold": 1000 }]'
            theme={theme}
          />
        </ParameterSection>
      </div>
      <div className="flex gap-2">
        <button
          className="p-2 px-4 w-full sm:w-auto rounded-lg disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-800 dark:disabled:text-slate-400 bg-emerald-600 dark:bg-emerald-500 text-white font-bold hover:bg-emerald-700 dark:hover:bg-emerald-400 focus:outline-none"
          onClick={save}
          disabled={!dirty}
        >
          Save
        </button>
        <button
          className="p-2 px-4 w-full sm:w-auto rounded-lg disabled:bg-slate-100 dark:disabled:bg-slate-500 disabled:text-slate-400 dark:disabled:text-slate-800 bg-slate-200 text-slate-800 font-bold hover:bg-slate-300 focus:outline-none"
          onClick={() => setDraft(settings)}
          disabled={!dirty}
        >
          Reset
        </button>
      </div>
    </div>
  );
};

const SamplingSettings = ({
  settings,
  setSettings,
}: {
  settings: Settings;
  setSettings: (settings: Settings) => void;
}) => {
  return <ResponsesParameterForm settings={settings} setSettings={setSettings} />;
};

const SamplingSettingsDialog = ({
  settings,
  setSettings,
  settingsOpen,
  setSettingsOpen,
}: {
  settings: Settings;
  setSettings: (settings: Settings) => void;
  settingsOpen: boolean;
  setSettingsOpen: (settingsOpen: boolean) => void;
}) => {
  const modelRef = useRef<HTMLInputElement | null>(null);

  return (
    <Dialog
      open={settingsOpen}
      onClose={() => setSettingsOpen(false)}
      className="relative z-50"
      initialFocus={modelRef}
    >
      <div className="fixed inset-0 bg-black/30" aria-hidden="true" />
      <div className="fixed inset-0 flex w-screen items-start sm:items-center justify-center p-0 sm:p-4 max-h-dvh">
        <Dialog.Panel className="shadow-xl rounded-b-lg sm:rounded-lg border max-w-none sm:max-w-xl w-full bg-white dark:bg-slate-900 p-0 gap-2 flex flex-col max-h-dvh">
          <div className="p-4 pb-0">
            <div className="flex justify-between">
              <Dialog.Title className="font-bold text-lg">
                Parameters
              </Dialog.Title>
              <button
                className="focus:outline-none text-slate-600 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-400"
                onClick={() => setSettingsOpen(false)}
              >
                <X className="w-5 h-5 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-400" />
              </button>
            </div>
            <Dialog.Description className="text-slate-500 dark:text-slate-400">
              Configure Responses API create parameters.
            </Dialog.Description>
          </div>
          <ResponsesParameterForm
            settings={settings}
            setSettings={setSettings}
            onSave={() => setSettingsOpen(false)}
            modelRef={modelRef}
          />
        </Dialog.Panel>
      </div>
    </Dialog>
  );
};

const RESPONSE_TOOL_EXAMPLES: { label: string; tool: ResponseTool }[] = [
  {
    label: "Function",
    tool: {
      type: "function",
      name: "get_weather",
      description: "Get the weather for a city.",
      parameters: {
        type: "object",
        properties: {
          city: { type: "string" },
        },
        required: ["city"],
        additionalProperties: false,
      },
      strict: true,
    },
  },
  {
    label: "Web Search Preview",
    tool: {
      type: "web_search_preview",
    },
  },
  {
    label: "Web Search",
    tool: {
      type: "web_search",
    },
  },
  {
    label: "File Search",
    tool: {
      type: "file_search",
      vector_store_ids: [],
    },
  },
  {
    label: "Code Interpreter",
    tool: {
      type: "code_interpreter",
      container: { type: "auto" },
    },
  },
  {
    label: "Image Generation",
    tool: {
      type: "image_generation",
    },
  },
  {
    label: "Computer Use",
    tool: {
      type: "computer_use_preview",
      display_width: 1024,
      display_height: 768,
      environment: "browser",
    },
  },
  {
    label: "MCP",
    tool: {
      type: "mcp",
      server_label: "deepwiki",
      server_url: "https://mcp.deepwiki.com/mcp",
      require_approval: "never",
    },
  },
  {
    label: "Custom",
    tool: {
      type: "custom",
      name: "run_tool",
      description: "Run a custom tool.",
    },
  },
  {
    label: "Local Shell",
    tool: {
      type: "local_shell",
    },
  },
  {
    label: "Shell",
    tool: {
      type: "shell",
      environment: { type: "container_auto" },
    },
  },
  {
    label: "Apply Patch",
    tool: {
      type: "apply_patch",
    },
  },
];

const stringifyJSON = (value: unknown) => JSON.stringify(value, null, 2);

const parseToolsJSON = (value: string) => {
  const parsed = JSON.parse(value);
  const tools = normalizeResponseTools(parsed);
  if (!Array.isArray(parsed) || tools.length !== parsed.length) {
    throw new Error("tools must be a JSON array of Responses tool objects.");
  }

  return tools;
};

const parseToolChoiceJSON = (value: string) => {
  const parsed = JSON.parse(value);
  const toolChoice = normalizeResponseToolChoice(parsed);
  if (toolChoice === INITIAL_TOOL_CHOICE && parsed !== INITIAL_TOOL_CHOICE) {
    throw new Error("tool_choice must be auto, none, required, or an object.");
  }

  return toolChoice;
};

const ToolSettingsForm = ({
  tools,
  setTools,
  toolChoice,
  setToolChoice,
  onSave,
  toolChoiceRef,
}: {
  tools: ResponseTool[];
  setTools: (tools: ResponseTool[]) => void;
  toolChoice: ResponseToolChoice;
  setToolChoice: (toolChoice: ResponseToolChoice) => void;
  onSave?: () => void;
  toolChoiceRef?: React.Ref<HTMLSelectElement>;
}) => {
  const [toolsJSON, setToolsJSON] = useState(stringifyJSON(tools));
  const [toolChoiceMode, setToolChoiceMode] = useState(
    typeof toolChoice === "string" ? toolChoice : "json"
  );
  const [toolChoiceJSON, setToolChoiceJSON] = useState(stringifyJSON(toolChoice));
  const [parseError, setParseError] = useState<string | null>(null);
  const { theme } = useTheme();
  const dirty =
    toolsJSON !== stringifyJSON(tools) ||
    toolChoiceJSON !== stringifyJSON(toolChoice);

  useEffect(() => {
    setToolsJSON(stringifyJSON(tools));
  }, [tools]);

  useEffect(() => {
    setToolChoiceMode(typeof toolChoice === "string" ? toolChoice : "json");
    setToolChoiceJSON(stringifyJSON(toolChoice));
  }, [toolChoice]);

  const addToolExample = (tool: ResponseTool) => {
    try {
      const parsedTools = parseToolsJSON(toolsJSON);
      setToolsJSON(stringifyJSON([...parsedTools, tool]));
      setParseError(null);
    } catch (error) {
      setParseError(error instanceof Error ? error.message : String(error));
    }
  };

  const save = () => {
    try {
      const nextTools = parseToolsJSON(toolsJSON);
      const nextToolChoice =
        toolChoiceMode === "json"
          ? parseToolChoiceJSON(toolChoiceJSON)
          : normalizeResponseToolChoice(toolChoiceMode);
      setTools(nextTools);
      setToolChoice(nextToolChoice);
      setParseError(null);
      onSave?.();
    } catch (error) {
      setParseError(error instanceof Error ? error.message : String(error));
    }
  };

  const reset = () => {
    setToolsJSON(stringifyJSON(tools));
    setToolChoiceMode(typeof toolChoice === "string" ? toolChoice : "json");
    setToolChoiceJSON(stringifyJSON(toolChoice));
    setParseError(null);
  };

  return (
    <div className="w-full h-full p-4 gap-2 flex flex-col">
      <div>
        <div className="flex justify-between">
          <h1 className="font-bold text-lg">Tools</h1>
        </div>
        <p className="text-slate-500 dark:text-slate-400">
          Configure Responses tools and tool_choice.
        </p>
      </div>
      <div className="flex flex-col gap-4 py-4 overflow-y-auto px-2 -mx-2">
        <SelectInput
          label="tool_choice"
          value={toolChoiceMode}
          onChange={(value) => {
            setToolChoiceMode(value);
            if (value !== "json") {
              setToolChoiceJSON(stringifyJSON(value));
            }
          }}
          options={[
            { label: "auto", value: "auto" },
            { label: "none", value: "none" },
            { label: "required", value: "required" },
            { label: "JSON object", value: "json" },
          ]}
          selectRef={toolChoiceRef}
        />
        {toolChoiceMode === "json" && (
          <JsonInput
            label="tool_choice JSON"
            value={toolChoiceJSON}
            onChange={setToolChoiceJSON}
            placeholder='{ "type": "function", "name": "get_weather" }'
            theme={theme}
          />
        )}
        <div className="flex flex-col gap-2">
          <label className="text-slate-800 dark:text-slate-400 text-sm font-bold">
            Add example tool
          </label>
          <div className="flex flex-wrap gap-2">
            {RESPONSE_TOOL_EXAMPLES.map((example) => (
              <button
                key={example.label}
                onClick={() => addToolExample(example.tool)}
                className="px-2 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-sm font-bold"
              >
                {example.label}
              </button>
            ))}
          </div>
        </div>
        <JsonInput
          label="tools"
          value={toolsJSON}
          onChange={setToolsJSON}
          placeholder='[{ "type": "web_search_preview" }]'
          theme={theme}
        />
        {parseError && (
          <div className="text-sm text-red-600 dark:text-red-400">
            {parseError}
          </div>
        )}
      </div>
      <div className="flex gap-2">
        <button
          className="p-2 px-4 w-full sm:w-auto rounded-lg disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-800 dark:disabled:text-slate-400 bg-emerald-600 text-white font-bold hover:bg-emerald-700 dark:hover:bg-emerald-500 focus:outline-none"
          onClick={save}
          disabled={!dirty}
        >
          Save
        </button>
        <button
          onClick={reset}
          className="p-2 px-4 w-full sm:w-auto rounded-lg disabled:bg-slate-100 dark:disabled:bg-slate-500 disabled:text-slate-400 dark:disabled:text-slate-800 bg-slate-200 text-slate-800 font-bold hover:bg-slate-300 focus:outline-none"
          disabled={!dirty && !parseError}
        >
          Reset
        </button>
      </div>
    </div>
  );
};

const ToolSettings = ({
  tools,
  setTools,
  toolChoice,
  setToolChoice,
}: {
  tools: ResponseTool[];
  setTools: (tools: ResponseTool[]) => void;
  toolChoice: ResponseToolChoice;
  setToolChoice: (toolChoice: ResponseToolChoice) => void;
}) => {
  return (
    <ToolSettingsForm
      tools={tools}
      setTools={setTools}
      toolChoice={toolChoice}
      setToolChoice={setToolChoice}
    />
  );
};

const ToolSettingsDialog = ({
  tools,
  setTools,
  toolChoice,
  setToolChoice,
  settingsOpen,
  setSettingsOpen,
}: {
  tools: ResponseTool[];
  setTools: (tools: ResponseTool[]) => void;
  toolChoice: ResponseToolChoice;
  setToolChoice: (toolChoice: ResponseToolChoice) => void;
  settingsOpen: boolean;
  setSettingsOpen: (open: boolean) => void;
}) => {
  const toolChoiceRef = useRef<HTMLSelectElement | null>(null);

  return (
    <Dialog
      open={settingsOpen}
      onClose={() => setSettingsOpen(false)}
      className="relative z-50"
      initialFocus={toolChoiceRef}
    >
      <div className="fixed inset-0 bg-black/30" aria-hidden="true" />
      <div className="fixed inset-0 flex w-screen items-start sm:items-center justify-center p-0 sm:p-4 max-h-dvh">
        <Dialog.Panel className="shadow-xl rounded-b-lg sm:rounded-lg border max-w-none sm:max-w-xl w-full bg-white dark:bg-slate-900 p-0 gap-2 flex flex-col max-h-dvh">
          <div className="p-4 pb-0">
            <div className="flex justify-between">
              <Dialog.Title className="font-bold text-lg">Tools</Dialog.Title>
              <button
                className="focus:outline-none text-slate-600 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-400"
                onClick={() => setSettingsOpen(false)}
              >
                <X className="w-5 h-5 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-400" />
              </button>
            </div>
            <Dialog.Description className="text-slate-500 dark:text-slate-400">
              Configure Responses tools and tool_choice.
            </Dialog.Description>
          </div>
          <ToolSettingsForm
            tools={tools}
            setTools={setTools}
            toolChoice={toolChoice}
            setToolChoice={setToolChoice}
            onSave={() => setSettingsOpen(false)}
            toolChoiceRef={toolChoiceRef}
          />
        </Dialog.Panel>
      </div>
    </Dialog>
  );
};

const getCopyUrl = ({
  messages,
  tools,
  toolChoice,
  settings,
}: {
  messages: PlaygroundMessage[];
  tools: ResponseTool[];
  toolChoice: ResponseToolChoice;
  settings: Settings;
}) => {
  const baseUrl =
    window.location.protocol +
    "//" +
    window.location.host +
    window.location.pathname;
  let url = `${baseUrl}/?`;
  // copy messages if different than INITIAL_MESSAGES
  if (JSON.stringify(messages) !== JSON.stringify(INITIAL_MESSAGES)) {
    url += `messages=${encodeURIComponent(JSON.stringify(messages))}&`;
  }
  // copy tools if different than INITIAL_TOOLS
  if (JSON.stringify(tools) !== JSON.stringify(INITIAL_TOOLS)) {
    url += `tools=${encodeURIComponent(JSON.stringify(tools))}&`;
  }
  // copy tool choice if different than INITIAL_TOOL_CHOICE
  if (JSON.stringify(toolChoice) !== JSON.stringify(INITIAL_TOOL_CHOICE)) {
    url += `tool_choice=${encodeURIComponent(JSON.stringify(toolChoice))}&`;
  }
  // copy settings if different than INITIAL_SETTINGS
  if (JSON.stringify(settings) !== JSON.stringify(INITIAL_SETTINGS)) {
    url += `settings=${encodeURIComponent(JSON.stringify(settings))}`;
  }
  return url;
};

const ShowScrollToBottom = ({
  elementRef,
  children,
  deps,
}: {
  elementRef: React.RefObject<HTMLElement>;
  children: React.ReactNode;
  deps?: any[];
}) => {
  const [showScrollButton, setShowScrollButton] = useState(false);
  useEffect(() => {
    const checkScroll = () => {
      if (!elementRef.current) {
        return;
      }
      const distanceToBottom =
        elementRef.current.scrollHeight -
        elementRef.current.scrollTop -
        elementRef.current.clientHeight;
      const isAtBottom = distanceToBottom <= 5;
      const hasScrollBar =
        elementRef.current.scrollHeight > elementRef.current.clientHeight;
      // show scroll button
      setShowScrollButton(hasScrollBar && !isAtBottom);
    };
    checkScroll();
    const container = elementRef.current;
    if (!container) {
      return;
    }
    // scroll events
    container.addEventListener("scroll", () => {
      checkScroll();
    });
    // resize events
    container.addEventListener("resize", checkScroll);
    window.addEventListener("resize", checkScroll);
    return () => {
      container.removeEventListener("scroll", checkScroll);
      container.removeEventListener("resize", checkScroll);
      window.removeEventListener("resize", checkScroll);
    };
  }, [elementRef, deps]);
  return showScrollButton ? <>{children}</> : null;
};

const ErrorToast = ({
  error,
  dismiss,
}: {
  error: Error;
  dismiss: () => void;
}) => {
  return (
    <div className="absolute top-0 left-0 right-0 flex justify-center items-center p-2 pointer-events-none">
      <div className="max-w-full flex gap-2 p-4 bg-red-500 text-white font-bold rounded-lg items-baseline shadow-lg pointer-events-auto">
        <div>Error:</div>
        <div className="flex-1 overflow-auto">{error.message}</div>
        <button onClick={dismiss}>
          <X className="w-5 h-5 -mb-1" />
        </button>
      </div>
    </div>
  );
};

const appendOutputContentToAssistantContent = (
  content: PlaygroundAssistantMessage["content"],
  rawContent: unknown
) => {
  if (!Array.isArray(rawContent)) {
    return content;
  }

  return rawContent.reduce((currentContent, item) => {
    if (!isRecord(item)) {
      return currentContent;
    }

    if (item.type === "output_text" || item.type === "text") {
      const text = getFirstString(item.text, item.content);
      return text === null
        ? currentContent
        : appendAssistantContentBlock(currentContent, {
            type: "text",
            text,
          });
    }

    if (item.type === "refusal") {
      const refusal = getFirstString(item.refusal, item.text, item.content);
      return refusal === null
        ? currentContent
        : appendAssistantContentBlock(currentContent, {
            type: "refusal",
            refusal,
          });
    }

    return currentContent;
  }, content);
};

const normalizeResponseFunctionCall = (
  item: Record<string, unknown>
): ResponseFunctionToolCall | null => {
  if (item.type !== "function_call" || typeof item.name !== "string") {
    return null;
  }

  const callId = getFirstString(item.call_id, item.id);
  return {
    type: "function_call",
    call_id: callId ?? `call_${Date.now()}`,
    name: item.name,
    arguments: typeof item.arguments === "string" ? item.arguments : "",
    ...(typeof item.id === "string" ? { id: item.id } : {}),
    ...(typeof item.status === "string" ? { status: item.status } : {}),
  };
};

const upsertFunctionCall = (
  calls: ResponseFunctionToolCall[] | undefined,
  nextCall: ResponseFunctionToolCall
) => {
  const currentCalls = calls ?? [];
  const index = currentCalls.findIndex(
    (call) =>
      call.call_id === nextCall.call_id ||
      (nextCall.id !== undefined && call.id === nextCall.id)
  );

  if (index === -1) {
    return [...currentCalls, nextCall];
  }

  return currentCalls.map((call, callIndex) =>
    callIndex === index ? { ...call, ...nextCall } : call
  );
};

const appendResponseOutputItem = (
  message: PlaygroundAssistantMessage,
  item: unknown
): PlaygroundAssistantMessage => {
  if (!isRecord(item)) {
    return message;
  }

  if (item.type === "message") {
    return {
      ...message,
      content: appendOutputContentToAssistantContent(
        message.content,
        item.content
      ),
    };
  }

  if (item.type === "function_call") {
    const functionCall = normalizeResponseFunctionCall(item);
    if (!functionCall) {
      return message;
    }

    return {
      ...message,
      tool_calls: upsertFunctionCall(message.tool_calls, functionCall),
    };
  }

  if (item.type === "reasoning") {
    return {
      ...message,
      content: appendThinkingToAssistantContent(
        appendThinkingToAssistantContent(message.content, item.summary),
        item.content
      ),
    };
  }

  return message;
};

const normalizeAssistantMessageFromResponse = (
  rawResponse: unknown
): PlaygroundAssistantMessage => {
  let message: PlaygroundAssistantMessage = { role: "assistant" };

  if (!isRecord(rawResponse)) {
    return message;
  }

  if (Array.isArray(rawResponse.output)) {
    message = rawResponse.output.reduce(
      (currentMessage, item) => appendResponseOutputItem(currentMessage, item),
      message
    );
  } else if (typeof rawResponse.output_text === "string") {
    message = {
      ...message,
      content: appendAssistantContentBlock(message.content, {
        type: "text",
        text: rawResponse.output_text,
      }),
    };
  }

  return message;
};

async function* streamResponseEvents(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split(/\r?\n\r?\n/);
    buffer = chunks.pop() ?? "";

    for (const chunk of chunks) {
      const event = parseSSEEvent(chunk);
      if (event) {
        yield event;
      }
    }
  }

  buffer += decoder.decode();
  const event = parseSSEEvent(buffer);
  if (event) {
    yield event;
  }
}

const parseSSEEvent = (chunk: string) => {
  const data = chunk
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trimStart())
    .join("\n");

  if (data === "" || data === "[DONE]") {
    return null;
  }

  return JSON.parse(data);
};

const appendFunctionCallArgumentsDelta = (
  message: PlaygroundAssistantMessage,
  event: Record<string, unknown>
): PlaygroundAssistantMessage => {
  const delta = getFirstString(event.delta, event.arguments);
  if (delta === null) {
    return message;
  }

  const callId = getFirstString(event.call_id, event.item_id);
  const calls = message.tool_calls ?? [];
  const index =
    callId === null
      ? calls.length - 1
      : calls.findIndex((call) => call.call_id === callId || call.id === callId);

  if (index < 0) {
    return {
      ...message,
      tool_calls: [
        ...calls,
        {
          type: "function_call",
          call_id: callId ?? `call_${Date.now()}`,
          name: "",
          arguments: delta,
        },
      ],
    };
  }

  return {
    ...message,
    tool_calls: calls.map((call, callIndex) =>
      callIndex === index
        ? { ...call, arguments: call.arguments + delta }
        : call
    ),
  };
};

const applyResponseStreamEvent = (
  message: PlaygroundAssistantMessage,
  event: unknown
): PlaygroundAssistantMessage => {
  if (!isRecord(event)) {
    return message;
  }

  if (event.type === "response.completed") {
    return normalizeAssistantMessageFromResponse(event.response);
  }

  if (event.type === "response.output_text.delta") {
    const delta = getFirstString(event.delta, event.text);
    return delta === null
      ? message
      : appendAssistantDelta(message, { content: delta });
  }

  if (event.type === "response.refusal.delta") {
    const delta = getFirstString(event.delta, event.refusal);
    return delta === null
      ? message
      : appendAssistantDelta(message, { refusal: delta });
  }

  if (
    event.type === "response.reasoning_summary_text.delta" ||
    event.type === "response.reasoning_text.delta"
  ) {
    const delta = getFirstString(event.delta, event.text);
    return delta === null
      ? message
      : appendAssistantDelta(message, { reasoning: delta });
  }

  if (
    event.type === "response.output_item.added" ||
    event.type === "response.output_item.done"
  ) {
    return appendResponseOutputItem(message, event.item);
  }

  if (
    event.type === "response.function_call_arguments.delta" ||
    event.type === "response.function_call_arguments.done"
  ) {
    return appendFunctionCallArgumentsDelta(message, event);
  }

  return message;
};

const getInitialMessagesFromParams = (params: URLSearchParams) => {
  const initialMessagesParam = params.get("messages");
  let initialMessages = INITIAL_MESSAGES;
  if (initialMessagesParam) {
    try {
      initialMessages = normalizePlaygroundMessages(
        JSON.parse(initialMessagesParam)
      );
    } catch (error) {
      console.error("Error parsing initialMessages query parameter:", error);
    }
  }
  return initialMessages;
};

const getInitialToolsFromParams = (params: URLSearchParams) => {
  const initialToolsParam = params.get("tools");
  let initialTools: ResponseTool[] = INITIAL_TOOLS;
  if (initialToolsParam) {
    try {
      initialTools = normalizeResponseTools(JSON.parse(initialToolsParam));
    } catch (error) {
      console.error("Error parsing initialTools query parameter:", error);
    }
  }
  return initialTools;
};

const getInitialToolChoiceFromParams = (params: URLSearchParams) => {
  const initialToolChoiceParam = params.get("tool_choice");
  let initialToolChoice: ResponseToolChoice = INITIAL_TOOL_CHOICE;
  if (initialToolChoiceParam) {
    try {
      initialToolChoice = normalizeResponseToolChoice(
        JSON.parse(initialToolChoiceParam)
      );
    } catch (error) {
      console.error("Error parsing initialToolChoice query parameter:", error);
    }
  }
  return initialToolChoice;
};

const getInitialSettingsFromParams = (params: URLSearchParams) => {
  const initialSettingsParam = params.get("settings");
  let initialSettings: Settings = INITIAL_SETTINGS;
  if (initialSettingsParam) {
    try {
      initialSettings = normalizeSettings({
        ...initialSettings,
        ...JSON.parse(initialSettingsParam),
      });
    } catch (error) {
      console.error("Error parsing initialSettings query parameter:", error);
    }
  }
  return initialSettings;
};

export default function Home() {
  const queryParams = useSearchParams();
  const [messages, setMessages] = useState<PlaygroundMessage[]>(
    getInitialMessagesFromParams(queryParams)
  );
  const [tools, setTools] = useState<ResponseTool[]>(
    getInitialToolsFromParams(queryParams)
  );
  const [toolChoice, setToolChoice] = useState<ResponseToolChoice>(
    getInitialToolChoiceFromParams(queryParams)
  );
  const [settings, setSettings] = useState<Settings>(
    getInitialSettingsFromParams(queryParams)
  );
  const [abortController, setAbortController] =
    useState<AbortController | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [samplingSettingsOpen, setSamplingSettingsOpen] = useState(false);
  const [toolSettingsOpen, setToolSettingsOpen] = useState(false);
  const [completionMetrics, setCompletionMetrics] = useState<{
    startTime: number;
    endTime: number | null;
    firstTokenTime: number | null;
    latestTokenTime: number | null;
    nTokens: number | null;
  } | null>(null);
  const messageContainerRef = useRef<HTMLDivElement>(null);
  const messagesContainerBottomRef = useRef<HTMLButtonElement>(null);
  const [error, setError] = useState<Error | null>(null);
  const [darkMode, setDarkMode] = useState(false);
  const { theme, setTheme } = useTheme();
  const deleteMessage = (index: number) => {
    const newMessages = [...messages];
    newMessages.splice(index, 1);
    setMessages(newMessages);
  };
  const addNewMessage = () => {
    setMessages((messages) => {
      const newMessages = [...messages];
      newMessages.push({ role: "user", content: "" });
      return newMessages;
    });
  };
  const sendMessage = () => {
    setMessages((messages) => [...messages, { role: "assistant" }]);
    const abortController = new AbortController();
    setAbortController(abortController);
    const signal = abortController.signal;
    const now = Date.now();
    setCompletionMetrics({
      startTime: now,
      firstTokenTime: null,
      latestTokenTime: now,
      nTokens: null,
      endTime: null,
    });
    createResponse(messages, settings, tools, toolChoice, { signal })
      .then(async (result) => {
        if (result.kind === "json") {
          const assistantMessage = normalizeAssistantMessageFromResponse(
            result.response
          );
          setMessages((messages) => [
            ...messages.slice(0, -1),
            assistantMessage,
          ]);
          setCompletionMetrics(null);
          return;
        }

        for await (const event of streamResponseEvents(result.stream)) {
          setCompletionMetrics((metrics) => {
            if (metrics) {
              const now = Date.now();
              return {
                ...metrics,
                firstTokenTime: metrics.firstTokenTime ?? now,
                latestTokenTime: now,
                nTokens: metrics.nTokens ? metrics.nTokens + 1 : 1,
              };
            }
            return null;
          });
          setMessages((messages) => {
            const lastMessage = messages[
              messages.length - 1
            ] as PlaygroundAssistantMessage;
            return [
              ...messages.slice(0, -1),
              applyResponseStreamEvent(lastMessage, event),
            ];
          });

          // scroll to bottom
          if (messageContainerRef.current) {
            messagesContainerBottomRef.current?.scrollIntoView({
              behavior: "instant",
            });
          }
        }
        setCompletionMetrics((metrics) => {
          if (metrics) {
            const now = Date.now();
            return {
              ...metrics,
              endTime: now,
            };
          }
          return null;
        });
      })
      .catch((error) => {
        console.error(error);
        setError(error);
      })
      .finally(() => {
        setAbortController(null);
      });
  };
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/open-responses-playground/sw.js")
        .then((registration) =>
          console.log(
            "Service Worker registration successful with scope: ",
            registration.scope
          )
        )
        .catch((err) =>
          console.log("Service Worker registration failed: ", err)
        );
    } else {
      console.log("Service Worker not supported");
    }
  }, []);
  useEffect(() => {
    if (theme === "dark") {
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute("content", "#0f172a");
    } else {
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute("content", "#fafaf9");
    }
  }, [theme]);
  return (
    <div
      className="flex h-dvh flex-col items-center justify-between p-0 sm:p-2 lg:p-4 bg-stone-200 dark:bg-slate-800 relative overflow-hidden text-slate-800 dark:text-slate-200"
      onKeyDown={(e) => {
        // ctr+enter sends message
        if (e.key === "Enter" && e.ctrlKey) {
          sendMessage();
        }
      }}
      autoFocus
      tabIndex={0}
    >
      <div className="p-1 sm:p-4 flex flex-col border rounded-none sm:rounded-lg shadow-lg grow max-w-screen-2xl w-full bg-stone-50 dark:bg-slate-900 overflow-hidden">
        <div className="w-full py-3 pl-3 pr-2 sm:pl-6 sm:pr-3 pb-4 border-b border-slate-200 dark:border-slate-700 sm:border-none flex justify-between items-center sm:items-baseline overflow-hidden">
          <div className="flex flex-col">
            <h1 className="text-lg font-bold">Open Responses Playground</h1>
            <p className="text-slate-500 dark:text-slate-400 hidden sm:block">
              Test out OpenAI <code>/v1/responses</code> compatible web servers.
              <br />
              <span className="inline-flex gap-2">
                <a
                  href="https://platform.openai.com/docs/guides/responses-api"
                  className="text-emerald-600 hover:underline"
                >
                  Documentation
                </a>
                <a
                  href="https://platform.openai.com/docs/api-reference/responses/create"
                  className="text-emerald-600 hover:underline"
                >
                  API Reference
                </a>
              </span>
            </p>
          </div>
          <div className="flex gap-2">
            {theme === "dark" ? (
              <button
                onClick={() => setTheme("light")}
                className="focus:outline-none"
                title="Light mode"
              >
                <Sun className="w-5 h-5 text-slate-500 hover:text-slate-800 dark:hover:text-slate-400" />
              </button>
            ) : (
              <button
                onClick={() => setTheme("dark")}
                className="focus:outline-none"
                title="Dark mode"
              >
                <Moon className="w-5 h-5 text-slate-500 hover:text-slate-800 dark:hover:text-slate-400" />
              </button>
            )}
            <CopyButton
              value={() =>
                getCopyUrl({ messages, tools, toolChoice, settings })
              }
            />
            <button
              onClick={() => setSamplingSettingsOpen(!samplingSettingsOpen)}
              className="focus:outline-none block lg:hidden"
              title="Parameters"
            >
              <Settings2 className="w-5 h-5 text-slate-500 hover:text-slate-800 dark:hover:text-slate-400" />
            </button>
            <button
              onClick={() => setToolSettingsOpen(!toolSettingsOpen)}
              className="focus:outline-none block lg:hidden"
              title="Tools"
            >
              <Wrench className="w-5 h-5 text-slate-500 hover:text-slate-800 dark:hover:text-slate-400" />
            </button>
            <button
              onClick={() => setSettingsOpen(!settingsOpen)}
              className="focus:outline-none"
              title="Settings"
            >
              <Settings className="w-5 h-5 text-slate-500 hover:text-slate-800 dark:hover:text-slate-400" />
            </button>
          </div>
        </div>
        <div className="flex h-full overflow-hidden">
          <div className="flex flex-col justify-between flex-1 h-full overflow-hidden">
            <div className="flex flex-col items-start gap-2 pb-4 relative overflow-hidden">
              <div
                className="flex flex-col items-start gap-2 pb-4 w-full overflow-y-auto"
                ref={messageContainerRef}
              >
                <ul className="flex flex-col w-full divide-y divide-slate-200 dark:divide-slate-700">
                  {messages.map((message, index) => {
                    return (
                      <li key={index} className="flex-1">
                        <ChatMessage
                          message={message}
                          setMessage={(newMessage: any) => {
                            setMessages((messages) => {
                              const newMessages = [...messages];
                              newMessages[index] = newMessage;
                              return newMessages;
                            });
                          }}
                          deleteMessage={() => {
                            deleteMessage(index);
                          }}
                        />
                      </li>
                    );
                  })}
                </ul>
                <button
                  ref={messagesContainerBottomRef}
                  onClick={addNewMessage}
                  className="p-1 sm:p-4 px-3 sm:px-6 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center gap-2 w-full font-bold"
                >
                  <PlusCircle className="w-4 h-4" />
                  Add message
                </button>
              </div>
              <ShowScrollToBottom
                elementRef={messageContainerRef}
                deps={[messages]}
              >
                <div className="bottom-0 left-0 right-0 w-full absolute flex items-center justify-center pb-2">
                  <button
                    className="px-2 py-2 w-auto rounded-full bg-white dark:bg-slate-800 hover:bg-slate-100 text-slate-800 dark:text-slate-400 font-bold focus:outline-none border border-slate-200 dark:border-slate-700 shadow flex"
                    onClick={() => {
                      messagesContainerBottomRef.current?.scrollIntoView({
                        behavior: "instant",
                      });
                    }}
                  >
                    <ArrowDown />
                  </button>
                </div>
              </ShowScrollToBottom>
            </div>

            {/* section: send button, stop button, tool choice, completion metrics */}
            <div className="px-1 sm:px-4 pt-2 pb-1 border-t border-slate-200 dark:border-slate-700 sm:border-none flex flex-col-reverse sm:flex-row gap-2">
              {abortController && (
                <button
                  onClick={() => abortController.abort()}
                  className="px-4 py-2 w-full sm:w-auto rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold focus:outline-none"
                >
                  Stop
                </button>
              )}
              {!abortController && (
                <button
                  title="Submit message (CTRL+Enter)"
                  onClick={sendMessage}
                  className="px-4 py-2 w-full sm:w-auto rounded-lg font-bold bg-emerald-600 hover:bg-emerald-700 dark:hover:bg-emerald-500 text-white focus:outline-none"
                >
                  Submit
                </button>
              )}
              {tools.length > 0 && (
                <select
                  value={typeof toolChoice === "string" ? toolChoice : "json"}
                  onChange={(e) => {
                    if (
                      e.target.value === "auto" ||
                      e.target.value === "none" ||
                      e.target.value === "required"
                    ) {
                      setToolChoice(e.target.value);
                    }
                  }}
                  className="w-auto min-w-[14rem] p-1 sm:p-2 focus:ring-emerald-600 focus:ring-2 rounded-lg border border-slate-200 focus:border-slate-200 dark:border-slate-700 dark:focus:border-slate-700 dark:bg-slate-800"
                >
                  <option value="auto">Auto</option>
                  <option value="none">None</option>
                  <option value="required">Required</option>
                  {typeof toolChoice !== "string" && (
                    <option value="json">Custom tool_choice</option>
                  )}
                </select>
              )}
              {completionMetrics && (
                <div className="text-sm text-slate-500 dark:text-slate-400 flex flex-col">
                  {/* time to first token */}
                  {completionMetrics.firstTokenTime &&
                    completionMetrics.startTime && (
                      <div
                        className="flex justify-between gap-2"
                        title={`Time to first token: ${(
                          completionMetrics.firstTokenTime -
                          completionMetrics.startTime
                        ).toFixed(0)}ms`}
                      >
                        <span>TTFT: </span>
                        <span>
                          {(
                            completionMetrics.firstTokenTime -
                            completionMetrics.startTime
                          ).toFixed(0)}
                          ms
                        </span>
                      </div>
                    )}
                  {/* tokens per second */}
                  {completionMetrics.nTokens &&
                    completionMetrics.latestTokenTime &&
                    completionMetrics.firstTokenTime && (
                      <div
                        className="flex justify-between gap-2"
                        title={`Tokens per second: ${(
                          completionMetrics.nTokens /
                          ((completionMetrics.latestTokenTime -
                            completionMetrics.firstTokenTime) /
                            1000)
                        ).toFixed(2)}`}
                      >
                        <span>TPS: </span>
                        <span>
                          {(
                            completionMetrics.nTokens /
                            ((completionMetrics.latestTokenTime -
                              completionMetrics.firstTokenTime) /
                              1000)
                          ).toFixed(2)}
                        </span>
                      </div>
                    )}
                </div>
              )}
            </div>
          </div>

          <div className="hidden lg:flex flex-col max-w-md w-full overflow-hidden">
            <Tab.Group>
              <span className="px-2 flex">
                <Tab.List className="bg-slate-200 dark:bg-slate-800 p-1 rounded-lg font-bold flex w-full">
                  <Tab
                    className={({ selected }) =>
                      "flex-1 focus:outline-none py-1 px-4 " +
                      (selected
                        ? "bg-white dark:bg-slate-900 rounded-lg shadow text-slate-800 dark:text-slate-200"
                        : "bg-transparent text-slate-500 dark:text-slate-400")
                    }
                  >
                    Parameters
                  </Tab>
                  <Tab
                    className={({ selected }) =>
                      "flex-1 focus:outline-none py-1 px-4 " +
                      (selected
                        ? "bg-white dark:bg-slate-900 rounded-lg shadow text-slate-800 dark:text-slate-200"
                        : "bg-transparent text-slate-500 dark:text-slate-400")
                    }
                  >
                    Tools
                  </Tab>
                </Tab.List>
              </span>
              <Tab.Panels className="h-full overflow-hidden">
                <Tab.Panel className="h-full">
                  <SamplingSettings
                    settings={settings}
                    setSettings={setSettings}
                  />
                </Tab.Panel>
                <Tab.Panel className="h-full">
                  <ToolSettings
                    tools={tools}
                    setTools={setTools}
                    toolChoice={toolChoice}
                    setToolChoice={setToolChoice}
                  />
                </Tab.Panel>
              </Tab.Panels>
            </Tab.Group>
          </div>
        </div>
      </div>
      {settingsOpen && (
        <SettingsDialog
          settingsOpen={settingsOpen}
          setSettingsOpen={setSettingsOpen}
        />
      )}
      {samplingSettingsOpen && (
        <SamplingSettingsDialog
          settingsOpen={samplingSettingsOpen}
          setSettingsOpen={setSamplingSettingsOpen}
          settings={settings}
          setSettings={setSettings}
        />
      )}
      {toolSettingsOpen && (
        <ToolSettingsDialog
          tools={tools}
          setTools={setTools}
          toolChoice={toolChoice}
          setToolChoice={setToolChoice}
          settingsOpen={toolSettingsOpen}
          setSettingsOpen={setToolSettingsOpen}
        />
      )}
      {error && <ErrorToast error={error} dismiss={() => setError(null)} />}
    </div>
  );
}
