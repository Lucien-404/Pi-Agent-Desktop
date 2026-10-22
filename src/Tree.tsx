import { useMemo, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  type Node,
  type Edge,
  type ReactFlowInstance,
} from "@xyflow/react";
import dagre from "@dagrejs/dagre";
import "@xyflow/react/dist/style.css";
import {
  buildDisplayTree,
  inflateNativeTree,
} from "../packages/conversation-tree";
import type { Round, Snapshot } from "../packages/contracts";
export default function Tree({
  snapshot,
  onSelect,
}: {
  snapshot: Snapshot;
  onSelect: (round: Round) => void;
}) {
  const [list, setList] = useState(false);
  const [instance, setInstance] = useState<ReactFlowInstance>();
  const rounds = useMemo(
    () =>
      buildDisplayTree(
        snapshot.treeEncoding === "flat"
          ? inflateNativeTree(snapshot.tree)
          : snapshot.tree,
        { leafId: snapshot.leafId },
      ),
    [snapshot.tree, snapshot.treeEncoding, snapshot.leafId],
  );
  const flat = useMemo(() => {
    const walk = (nodes: Round[]): Round[] =>
      nodes.flatMap((n) => [n, ...walk(n.children)]);
    return walk(rounds);
  }, [rounds]);
  const graph = useMemo(() => {
    const nodes: Node[] = [],
      edges: Edge[] = [];
    const g = new dagre.graphlib.Graph()
      .setGraph({ rankdir: "TB", nodesep: 25, ranksep: 35 })
      .setDefaultEdgeLabel(() => ({}));
    const walk = (items: Round[], parent?: string) => {
      for (const round of items) {
        const id = round.headId + "-" + round.tailId;
        g.setNode(id, { width: 235, height: 88 });
        nodes.push({
          id,
          data: {
            label: (
              <div className="tree-node">
                <strong>
                  {round.label ||
                    round.question.slice(0, 70) ||
                    "空分支 / 记录"}
                </strong>
                <small>
                  {round.ids.includes(snapshot.leafId ?? "")
                    ? "● 当前位置 · "
                    : ""}
                  {round.answer.slice(0, 75) || "尚无回答"}
                </small>
              </div>
            ),
            round,
          },
          position: { x: 0, y: 0 },
          className: round.ids.includes(snapshot.leafId ?? "") ? "current" : "",
        });
        if (parent) {
          g.setEdge(parent, id);
          edges.push({ id: parent + id, source: parent, target: id });
        }
        walk(round.children, id);
      }
    };
    walk(rounds);
    dagre.layout(g);
    for (const node of nodes) {
      const position = g.node(node.id);
      node.position = { x: position.x - 117, y: position.y - 44 };
    }
    return { nodes, edges };
  }, [rounds, snapshot.leafId]);
  return (
    <div className="tree-view">
      <div className="tree-toolbar">
        <span>{flat.length} 个回合 · 点击仅预览</span>
        {!list && (
          <button
            onClick={() =>
              void instance?.fitView({
                nodes: graph.nodes.filter((n) => n.className === "current"),
                duration: 200,
                maxZoom: 1,
              })
            }
          >
            定位当前
          </button>
        )}
        <button onClick={() => setList(!list)}>
          {list ? "图形视图" : "列表视图"}
        </button>
      </div>
      {list ? (
        <div className="tree-list">
          {flat.map((r) => (
            <button key={r.headId + r.tailId} onClick={() => onSelect(r)}>
              {r.ids.includes(snapshot.leafId ?? "") ? "● " : ""}
              {r.label || r.question || "空分支"}
              <small>{r.answer.slice(0, 100)}</small>
            </button>
          ))}
        </div>
      ) : (
        <ReactFlow
          nodes={graph.nodes}
          onlyRenderVisibleElements
          onInit={setInstance}
          edges={graph.edges}
          onNodeClick={(_e, node) => onSelect(node.data.round as Round)}
          fitView
          minZoom={0.15}
          maxZoom={1.8}
          nodesDraggable={false}
          nodesConnectable={false}
        >
          <Background />
          <Controls />
        </ReactFlow>
      )}
    </div>
  );
}
