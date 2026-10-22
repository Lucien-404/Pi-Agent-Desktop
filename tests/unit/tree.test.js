import { test } from "vitest";
import assert from "node:assert/strict";
import {
  buildDisplayTree,
  inflateNativeTree,
} from "../../packages/conversation-tree/index.ts";
test("flat native transport retains exact parent IDs and labels", () => {
  const nodes = [
    {
      entry: {
        id: "a",
        parentId: "u",
        type: "message",
        message: { role: "assistant", content: "answer" },
      },
      children: [],
      label: "checkpoint",
    },
    {
      entry: {
        id: "u",
        parentId: null,
        type: "message",
        message: { role: "user", content: "question" },
      },
      children: [],
    },
  ];
  const roots = inflateNativeTree(nodes);
  assert.equal(roots.length, 1);
  assert.equal(roots[0].children[0].entry.id, "a");
  assert.equal(buildDisplayTree(roots)[0].label, "checkpoint");
  assert.equal(nodes[1].children.length, 0);
});
test("1000 native request rounds keep exact entry mapping", () => {
  let children = [];
  for (let i = 999; i >= 0; i--) {
    const answer = {
      entry: {
        id: "a" + i,
        type: "message",
        message: { role: "assistant", content: "answer" },
      },
      children,
    };
    children = [
      {
        entry: {
          id: "u" + i,
          type: "message",
          message: { role: "user", content: "question" },
        },
        children: [answer],
      },
    ];
  }
  const start = performance.now();
  const tree = buildDisplayTree(children, { leafId: "a999" });
  let count = 0,
    node = tree[0];
  while (node) {
    assert.equal(node.ids.length, 2);
    count++;
    node = node.children[0];
  }
  assert.equal(count, 1000);
  console.log("1000-round fold ms", performance.now() - start);
});
test("migrated native tree fixtures", () => {
  const raw = (id, role, content, children = []) => ({
    entry: { type: "message", id, message: { role, content } },
    children,
  });
  const tool = raw(
    "t",
    "assistant",
    [{ type: "toolCall", id: "call", name: "edit", arguments: {} }],
    [
      {
        entry: {
          type: "message",
          id: "r",
          message: { role: "toolResult", toolCallId: "call", content: "done" },
        },
        children: [
          raw("a", "assistant", "answer", [
            raw("u2", "user", "next", [raw("a2", "assistant", "next answer")]),
          ]),
        ],
      },
    ],
  );
  const tree = buildDisplayTree([raw("u", "user", "question", [tool])]);
  assert.equal(tree.length, 1);
  assert.equal(tree[0].question, "question");
  assert.equal(tree[0].answer, "answer");
  assert.equal(tree[0].tailId, "a");
  assert.equal(tree[0].activities[0].output, "done");
  assert.equal(tree[0].children[0].question, "next");
  const forked = buildDisplayTree([
    raw("u", "user", "shared", [
      raw("a", "assistant", "left"),
      raw("b", "assistant", "right"),
    ]),
  ]);
  assert.equal(forked.length, 2);
  assert.deepEqual(
    forked.map((node) => node.answer),
    ["left", "right"],
  );
  assert.deepEqual(buildDisplayTree([raw("u", "user", "pending")])[0].ids, [
    "u",
  ]);
  const metadataFork = buildDisplayTree([
    raw("u", "user", "q", [
      raw("a", "assistant", "a", [
        {
          entry: { type: "custom", id: "meta" },
          children: [
            raw("u2", "user", "left", [raw("a2", "assistant", "left reply")]),
          ],
        },
        raw("u3", "user", "right", [raw("a3", "assistant", "right reply")]),
      ]),
    ]),
  ]);
  assert.equal(metadataFork.length, 1);
  assert.equal(metadataFork[0].children.length, 2);
  assert.equal(
    buildDisplayTree([
      {
        entry: { type: "model_change", id: "m" },
        children: [raw("u", "user", "q", [raw("a", "assistant", "a")])],
      },
    ])[0].headId,
    "u",
  );
  const suffix = buildDisplayTree([
    raw("u", "user", "q", [
      raw("a", "assistant", "a", [
        {
          entry: { type: "custom", id: "checkpoint" },
          children: [raw("u2", "user", "next")],
        },
      ]),
    ]),
  ]);
  assert.equal(suffix[0].tailId, "checkpoint");
  assert.deepEqual(suffix[0].ids, ["u", "a", "checkpoint"]);
  assert.equal(suffix[0].children[0].headId, "u2");
  const toolSuffix = buildDisplayTree([
    raw("u", "user", "q", [
      raw(
        "t",
        "assistant",
        [{ type: "toolCall", id: "c", name: "read" }],
        [
          {
            entry: {
              id: "result",
              type: "message",
              message: {
                role: "toolResult",
                toolCallId: "c",
                content: "last tool output",
              },
            },
            children: [raw("next", "user", "next")],
          },
        ],
      ),
    ]),
  ]);
  assert.equal(toolSuffix[0].activities[0].output, "last tool output");
  assert.equal(toolSuffix[0].tailId, "result");
  // Rewinding a completed round with existing child rounds appends only metadata
  // at first. It must create an empty child slot, never a cloned sibling parent.
  const emptyBranch = {
    entry: {
      type: "custom",
      customType: "pi-web-git-config",
      id: "branch-config",
    },
    children: [
      {
        entry: {
          type: "custom",
          customType: "pi-web-git-point",
          id: "branch-point",
        },
        children: [
          {
            entry: {
              type: "custom",
              customType: "pi-web-session-options",
              id: "branch-options",
            },
            children: [],
          },
        ],
      },
    ],
  };
  const branchingRound = [
    raw("parent-u", "user", "parent question", [
      raw("parent-a", "assistant", "parent answer", [
        raw("old-u", "user", "existing child", [
          raw("old-a", "assistant", "existing answer"),
        ]),
        emptyBranch,
      ]),
    ]),
  ];
  const waiting = buildDisplayTree(branchingRound, {
    leafId: "branch-options",
  });
  assert.equal(waiting.length, 1);
  assert.equal(waiting[0].headId, "parent-u");
  assert.equal(waiting[0].children.length, 2);
  const pending = waiting[0].children[1];
  assert.equal(pending.pending, true);
  assert.equal(pending.question, "");
  assert.equal(pending.answer, "");
  assert.deepEqual(pending.activities, []);
  assert.deepEqual(pending.ids, [
    "branch-config",
    "branch-point",
    "branch-options",
  ]);
  assert.equal(pending.tailId, "branch-options");
  assert.equal(
    waiting[0].ids.includes("branch-options"),
    false,
    "the active leaf belongs to its empty child",
  );
  assert.equal(
    buildDisplayTree(branchingRound)[0].children.length,
    1,
    "inactive metadata-only branches stay hidden",
  );
  const optionsRaw = emptyBranch.children[0].children[0];
  optionsRaw.children.push(raw("new-u", "user", "new child"));
  const requested = buildDisplayTree(branchingRound, { leafId: "new-u" });
  assert.equal(requested.length, 1);
  assert.equal(requested[0].children.length, 2);
  assert.equal(requested[0].children[1].headId, "new-u");
  assert.equal(requested[0].children[1].question, "new child");
  assert.equal(requested[0].children[1].answer, "");
  optionsRaw.children[0].children.push(raw("new-a", "assistant", "new answer"));
  const answered = buildDisplayTree(branchingRound, { leafId: "new-a" });
  assert.equal(answered[0].children[1].headId, "new-u");
  assert.equal(answered[0].children[1].answer, "new answer");
  const sameRoundTools = buildDisplayTree([
    raw("shared-u", "user", "shared", [
      raw(
        "shared-call",
        "assistant",
        [{ type: "toolCall", id: "shared-call-id", name: "read" }],
        [
          {
            entry: {
              type: "message",
              id: "left-tool",
              message: {
                role: "toolResult",
                toolCallId: "shared-call-id",
                content: "left output",
              },
            },
            children: [raw("left-a", "assistant", "left answer")],
          },
          {
            entry: { type: "custom", id: "right-meta" },
            children: [
              {
                entry: {
                  type: "message",
                  id: "right-tool",
                  message: {
                    role: "toolResult",
                    toolCallId: "shared-call-id",
                    content: "right output",
                  },
                },
                children: [raw("right-a", "assistant", "right answer")],
              },
            ],
          },
        ],
      ),
    ]),
  ]);
  assert.equal(sameRoundTools.length, 2);
  assert.deepEqual(
    sameRoundTools.map((node) => node.activities[0].output),
    ["left output", "right output"],
  );
  console.log(
    "PASS: empty metadata branches remain children before/requested/answered, active leaf/checkpoints, genuine answer/tool forks stay isolated",
  );
  console.log(
    "PASS: paired conversation tree, tools, in-round forks, pending messages, metadata",
  );
});
