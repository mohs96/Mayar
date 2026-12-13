import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import {
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Network,
  GitBranch,
  Download,
  Search,
  BookOpen,
  Layers,
  FileText,
  ArrowLeftRight,
} from 'lucide-react';
import { Button, cn } from '../ui/Button';
import type {
  ConceptRelationEdge,
  DiscoveredChapterNode,
} from '../../services/curriculumPdfService';

export interface ConceptMapNodeDatum {
  id: string;
  label: string;
  nodeType: 'root' | 'chapter' | 'unit' | 'lesson';
  order?: number;
  description?: string;
  printedPageStart?: number;
  printedPageEnd?: number;
  learningObjectives?: string[];
  keyConcepts?: string[];
  chapterId?: string;
  existsInFirestore?: boolean;
  // Mutable simulation coordinates assigned by D3
  x?: number;
  y?: number;
  fx?: number | null;
  fy?: number | null;
  vx?: number;
  vy?: number;
}

export interface ConceptMapLinkDatum {
  id: string;
  source: string | ConceptMapNodeDatum;
  target: string | ConceptMapNodeDatum;
  linkKind: 'hierarchy' | 'prerequisite' | 'builds_on' | 'applies_to' | 'part_of';
  label?: string;
  description?: string;
}

interface ConceptMapProps {
  title?: string;
  chapters: DiscoveredChapterNode[];
  relations?: ConceptRelationEdge[];
  onSelectNode?: (node: ConceptMapNodeDatum) => void;
  height?: number;
}

function normalizeMatchText(s: string): string {
  return String(s || '')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const RELATION_LABEL_AR: Record<string, string> = {
  hierarchy: 'يندرج ضمن',
  prerequisite: 'متطلب سابق',
  builds_on: 'يبني على',
  applies_to: 'يطبّق في',
  part_of: 'جزء مفاهيمي من',
};

export function buildConceptGraphData(params: {
  rootTitle: string;
  chapters: DiscoveredChapterNode[];
  relations?: ConceptRelationEdge[];
  chapterFilterOrder?: number | 'all';
}): {
  nodes: ConceptMapNodeDatum[];
  links: ConceptMapLinkDatum[];
} {
  const nodes: ConceptMapNodeDatum[] = [];
  const links: ConceptMapLinkDatum[] = [];

  const rootId = 'root-subject';
  nodes.push({
    id: rootId,
    label: params.rootTitle || 'خريطة المنهج',
    nodeType: 'root',
  });

  const activeChapters =
    params.chapterFilterOrder && params.chapterFilterOrder !== 'all'
      ? params.chapters.filter((c) => c.order === params.chapterFilterOrder)
      : params.chapters;

  const titleToNodeId = new Map<string, string>();
  const allNonRootNodes: ConceptMapNodeDatum[] = [];

  activeChapters.forEach((ch, ci) => {
    const chId = `ch-${ch.existingId || ch.order || ci + 1}-${ci}`;
    const chNode: ConceptMapNodeDatum = {
      id: chId,
      label: ch.title,
      nodeType: 'chapter',
      order: ch.order,
      description: ch.description,
      printedPageStart: ch.printedPageStart,
      printedPageEnd: ch.printedPageEnd,
      chapterId: chId,
      existsInFirestore: ch.existsInFirestore,
    };
    nodes.push(chNode);
    allNonRootNodes.push(chNode);
    titleToNodeId.set(normalizeMatchText(ch.title), chId);

    links.push({
      id: `hier-root-${chId}`,
      source: rootId,
      target: chId,
      linkKind: 'hierarchy',
      label: 'فصل',
    });

    (ch.units || []).forEach((u, ui) => {
      const uId = `unit-${u.existingId || `${ci}-${ui}`}-${ui}`;
      const uNode: ConceptMapNodeDatum = {
        id: uId,
        label: u.title,
        nodeType: 'unit',
        order: u.order,
        description: u.description,
        printedPageStart: u.printedPageStart,
        printedPageEnd: u.printedPageEnd,
        chapterId: chId,
        existsInFirestore: u.existsInFirestore,
      };
      nodes.push(uNode);
      allNonRootNodes.push(uNode);
      titleToNodeId.set(normalizeMatchText(u.title), uId);

      links.push({
        id: `hier-${chId}-${uId}`,
        source: chId,
        target: uId,
        linkKind: 'hierarchy',
        label: 'وحدة',
      });

      (u.lessons || []).forEach((l, li) => {
        const lId = `lesson-${l.existingId || `${ci}-${ui}-${li}`}-${li}`;
        const lNode: ConceptMapNodeDatum = {
          id: lId,
          label: l.title,
          nodeType: 'lesson',
          order: l.order,
          description: l.description,
          printedPageStart: l.printedPageStart,
          printedPageEnd: l.printedPageEnd,
          learningObjectives: l.learningObjectives,
          keyConcepts: l.keyConcepts,
          chapterId: chId,
          existsInFirestore: l.existsInFirestore,
        };
        nodes.push(lNode);
        allNonRootNodes.push(lNode);
        titleToNodeId.set(normalizeMatchText(l.title), lId);

        links.push({
          id: `hier-${uId}-${lId}`,
          source: uId,
          target: lId,
          linkKind: 'hierarchy',
          label: 'درس',
        });
      });
    });
  });

  const findNodeIdByTitle = (rawTitle: string): string | null => {
    const norm = normalizeMatchText(rawTitle);
    if (!norm) return null;
    if (titleToNodeId.has(norm)) return titleToNodeId.get(norm)!;
    // Fuzzy containment fallback
    for (const candidate of allNonRootNodes) {
      const cNorm = normalizeMatchText(candidate.label);
      if (cNorm && (cNorm.includes(norm) || norm.includes(cNorm))) {
        return candidate.id;
      }
    }
    return null;
  };

  (params.relations || []).forEach((rel, idx) => {
    const sId = findNodeIdByTitle(rel.sourceTitle);
    const tId = findNodeIdByTitle(rel.targetTitle);
    if (!sId || !tId || sId === tId) return;
    links.push({
      id: rel.id || `rel-${idx}`,
      source: sId,
      target: tId,
      linkKind: rel.relationType || 'builds_on',
      label: RELATION_LABEL_AR[rel.relationType] || 'علاقة مفاهيمية',
      description: rel.description,
    });
  });

  return { nodes, links };
}

export function ConceptMap({
  title = 'الرياضيات — السادس العلمي',
  chapters,
  relations = [],
  onSelectNode,
  height = 560,
}: ConceptMapProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const zoomBehaviorRef = useRef<d3.ZoomBehavior<SVGSVGElement, unknown> | null>(null);

  const [layoutMode, setLayoutMode] = useState<'force' | 'tree'>('force');
  const [chapterFilter, setChapterFilter] = useState<number | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedNode, setSelectedNode] = useState<ConceptMapNodeDatum | null>(null);

  const graphData = useMemo(
    () =>
      buildConceptGraphData({
        rootTitle: title,
        chapters,
        relations,
        chapterFilterOrder: chapterFilter,
      }),
    [title, chapters, relations, chapterFilter]
  );

  // Connected relations for the node detail panel
  const selectedConnections = useMemo(() => {
    if (!selectedNode) return { incoming: [], outgoing: [] };
    const nodeById = new Map(graphData.nodes.map((n) => [n.id, n]));
    const resolveId = (endpoint: string | ConceptMapNodeDatum) =>
      typeof endpoint === 'string' ? endpoint : endpoint.id;

    const outgoing = graphData.links
      .filter((l) => resolveId(l.source) === selectedNode.id)
      .map((l) => ({
        link: l,
        node: nodeById.get(resolveId(l.target)),
      }))
      .filter((item) => Boolean(item.node));

    const incoming = graphData.links
      .filter((l) => resolveId(l.target) === selectedNode.id)
      .map((l) => ({
        link: l,
        node: nodeById.get(resolveId(l.source)),
      }))
      .filter((item) => Boolean(item.node));

    return { incoming, outgoing };
  }, [selectedNode, graphData]);

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const width = svgEl.clientWidth || 920;
    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    if (graphData.nodes.length <= 1) return;

    const defs = svg.append('defs');

    const createArrowMarker = (id: string, color: string) => {
      defs
        .append('marker')
        .attr('id', id)
        .attr('viewBox', '0 -5 10 10')
        .attr('refX', 22)
        .attr('refY', 0)
        .attr('markerWidth', 6)
        .attr('markerHeight', 6)
        .attr('orient', 'auto')
        .append('path')
        .attr('d', 'M0,-5L10,0L0,5')
        .attr('fill', color);
    };

    createArrowMarker('arrow-hierarchy', '#cbd5e1');
    createArrowMarker('arrow-prerequisite', '#d97706');
    createArrowMarker('arrow-builds_on', '#0284c7');
    createArrowMarker('arrow-applies_to', '#059669');
    createArrowMarker('arrow-part_of', '#6366f1');

    const gViewport = svg.append('g').attr('class', 'concept-map-viewport');

    const zoom = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.28, 3])
      .on('zoom', (event) => {
        gViewport.attr('transform', event.transform.toString());
      });

    zoomBehaviorRef.current = zoom;
    svg.call(zoom);

    const nodeFill = (d: ConceptMapNodeDatum) => {
      if (d.nodeType === 'root') return '#0f172a';
      if (d.nodeType === 'chapter') return '#0284c7';
      if (d.nodeType === 'unit') return '#4f46e5';
      return '#059669';
    };

    const nodeRadius = (d: ConceptMapNodeDatum) => {
      if (d.nodeType === 'root') return 22;
      if (d.nodeType === 'chapter') return 17;
      if (d.nodeType === 'unit') return 13;
      return 9;
    };

    const linkStroke = (kind: ConceptMapLinkDatum['linkKind']) => {
      if (kind === 'prerequisite') return '#d97706';
      if (kind === 'builds_on') return '#0284c7';
      if (kind === 'applies_to') return '#059669';
      if (kind === 'part_of') return '#6366f1';
      return '#cbd5e1';
    };

    const normSearch = normalizeMatchText(searchQuery);
    const isNodeMatched = (d: ConceptMapNodeDatum) =>
      !normSearch || normalizeMatchText(d.label).includes(normSearch);

    const handleSelect = (d: ConceptMapNodeDatum) => {
      setSelectedNode(d);
      onSelectNode?.(d);
    };

    if (layoutMode === 'tree') {
      // Build hierarchical tree structure from hierarchy links
      const nodeMap = new Map(graphData.nodes.map((n) => [n.id, { ...n, children: [] as any[] }]));
      const hierarchyLinks = graphData.links.filter((l) => l.linkKind === 'hierarchy');

      hierarchyLinks.forEach((l) => {
        const sId = typeof l.source === 'string' ? l.source : l.source.id;
        const tId = typeof l.target === 'string' ? l.target : l.target.id;
        const parent = nodeMap.get(sId);
        const child = nodeMap.get(tId);
        if (parent && child) {
          parent.children.push(child);
        }
      });

      const rootTreeData = nodeMap.get('root-subject');
      if (!rootTreeData) return;

      const root = d3.hierarchy(rootTreeData);
      const treeLayout = d3.tree<any>().nodeSize([40, 230]);
      treeLayout(root);

      const treeNodes = root.descendants();
      const treeLinks = root.links();

      // Center initial tree view
      const minX = d3.min(treeNodes, (d) => d.x ?? 0) ?? -200;
      const maxX = d3.max(treeNodes, (d) => d.x ?? 0) ?? 200;
      const midX = (minX + maxX) / 2;
      svg.call(
        zoom.transform,
        d3.zoomIdentity.translate(100, height / 2 - midX * 0.78).scale(0.78)
      );

      // Draw tree links
      gViewport
        .append('g')
        .attr('fill', 'none')
        .selectAll('path')
        .data(treeLinks)
        .join('path')
        .attr('stroke', '#cbd5e1')
        .attr('stroke-width', 1.8)
        .attr(
          'd',
          d3
            .linkHorizontal<any, any>()
            .x((d) => d.y)
            .y((d) => d.x)
        );

      // Draw semantic cross-relations on tree coordinates as dashed arcs
      const coordById = new Map(treeNodes.map((tn) => [tn.data.id, { x: tn.y, y: tn.x }]));
      const crossLinks = graphData.links.filter((l) => l.linkKind !== 'hierarchy');

      gViewport
        .append('g')
        .attr('fill', 'none')
        .selectAll('path')
        .data(crossLinks)
        .join('path')
        .attr('stroke', (l) => linkStroke(l.linkKind))
        .attr('stroke-width', 1.8)
        .attr('stroke-dasharray', '5,4')
        .attr('marker-end', (l) => `url(#arrow-${l.linkKind})`)
        .attr('d', (l) => {
          const sId = typeof l.source === 'string' ? l.source : l.source.id;
          const tId = typeof l.target === 'string' ? l.target : l.target.id;
          const a = coordById.get(sId);
          const b = coordById.get(tId);
          if (!a || !b) return '';
          const cx = (a.x + b.x) / 2 - 40;
          const cy = (a.y + b.y) / 2;
          return `M${a.x},${a.y} Q${cx},${cy} ${b.x},${b.y}`;
        });

      const nodeGroup = gViewport
        .append('g')
        .selectAll('g')
        .data(treeNodes)
        .join('g')
        .attr('transform', (d) => `translate(${d.y},${d.x})`)
        .style('cursor', 'pointer')
        .style('opacity', (d) => (isNodeMatched(d.data) ? 1 : 0.25))
        .on('click', (_, d) => handleSelect(d.data));

      nodeGroup
        .append('circle')
        .attr('r', (d) => nodeRadius(d.data))
        .attr('fill', (d) => nodeFill(d.data))
        .attr('stroke', '#ffffff')
        .attr('stroke-width', 2);

      nodeGroup
        .append('text')
        .attr('dy', '0.32em')
        .attr('x', (d) => (d.children ? -(nodeRadius(d.data) + 8) : nodeRadius(d.data) + 8))
        .attr('text-anchor', (d) => (d.children ? 'end' : 'start'))
        .style('font-family', 'Cairo, sans-serif')
        .style('font-size', (d) =>
          d.data.nodeType === 'chapter' ? '12px' : d.data.nodeType === 'unit' ? '11px' : '10px'
        )
        .style('font-weight', (d) => (d.data.nodeType === 'lesson' ? '600' : '700'))
        .attr('fill', '#0f172a')
        .text((d) =>
          d.data.label.length > 36 ? `${d.data.label.slice(0, 36)}…` : d.data.label
        );

      return;
    }

    // Force-Directed Interactive Mind Map
    const simNodes: ConceptMapNodeDatum[] = graphData.nodes.map((n) => ({ ...n }));
    const simLinks: ConceptMapLinkDatum[] = graphData.links.map((l) => ({ ...l }));

    const simulation = d3
      .forceSimulation<ConceptMapNodeDatum>(simNodes)
      .force(
        'link',
        d3
          .forceLink<ConceptMapNodeDatum, ConceptMapLinkDatum>(simLinks)
          .id((d) => d.id)
          .distance((l) => (l.linkKind === 'hierarchy' ? 78 : 135))
          .strength((l) => (l.linkKind === 'hierarchy' ? 0.8 : 0.35))
      )
      .force(
        'charge',
        d3.forceManyBody<ConceptMapNodeDatum>().strength((d) =>
          d.nodeType === 'root' ? -520 : d.nodeType === 'chapter' ? -360 : -190
        )
      )
      .force('center', d3.forceCenter(width / 2, height / 2))
      .force(
        'collide',
        d3.forceCollide<ConceptMapNodeDatum>().radius((d) => nodeRadius(d) + 26)
      );

    svg.call(zoom.transform, d3.zoomIdentity.translate(0, 0).scale(0.92));

    const linkElements = gViewport
      .append('g')
      .attr('fill', 'none')
      .selectAll<SVGPathElement, ConceptMapLinkDatum>('path')
      .data(simLinks)
      .join('path')
      .attr('stroke', (l) => linkStroke(l.linkKind))
      .attr('stroke-width', (l) => (l.linkKind === 'hierarchy' ? 1.6 : 2.1))
      .attr('stroke-dasharray', (l) => (l.linkKind === 'hierarchy' ? 'none' : '5,4'))
      .attr('stroke-opacity', (l) => (l.linkKind === 'hierarchy' ? 0.75 : 0.9))
      .attr('marker-end', (l) =>
        l.linkKind === 'hierarchy' ? '' : `url(#arrow-${l.linkKind})`
      );

    const dragBehavior = d3
      .drag<SVGGElement, ConceptMapNodeDatum>()
      .on('start', (event, d) => {
        if (!event.active) simulation.alphaTarget(0.3).restart();
        d.fx = d.x;
        d.fy = d.y;
      })
      .on('drag', (event, d) => {
        d.fx = event.x;
        d.fy = event.y;
      })
      .on('end', (event, d) => {
        if (!event.active) simulation.alphaTarget(0);
        d.fx = null;
        d.fy = null;
      });

    const nodeGroup = gViewport
      .append('g')
      .selectAll<SVGGElement, ConceptMapNodeDatum>('g')
      .data(simNodes)
      .join('g')
      .style('cursor', 'grab')
      .style('opacity', (d) => (isNodeMatched(d) ? 1 : 0.22))
      .call(dragBehavior)
      .on('click', (event, d) => {
        event.stopPropagation();
        handleSelect(d);
      });

    nodeGroup
      .append('circle')
      .attr('r', nodeRadius)
      .attr('fill', nodeFill)
      .attr('stroke', '#ffffff')
      .attr('stroke-width', 2.2);

    // Paint subtle white halo behind Arabic text for crystal legibility
    nodeGroup
      .append('text')
      .attr('dy', (d) => nodeRadius(d) + 14)
      .attr('text-anchor', 'middle')
      .style('font-family', 'Cairo, sans-serif')
      .style('font-size', (d) =>
        d.nodeType === 'root'
          ? '12px'
          : d.nodeType === 'chapter'
          ? '11px'
          : d.nodeType === 'unit'
          ? '10px'
          : '9px'
      )
      .style('font-weight', (d) => (d.nodeType === 'lesson' ? '600' : '800'))
      .attr('stroke', '#ffffff')
      .attr('stroke-width', 3.5)
      .attr('paint-order', 'stroke')
      .attr('fill', '#0f172a')
      .text((d) => (d.label.length > 30 ? `${d.label.slice(0, 30)}…` : d.label));

    // Tooltip on native title
    nodeGroup.append('title').text((d) => {
      const pageTxt =
        d.printedPageStart && d.printedPageEnd
          ? ` (ص ${d.printedPageStart}-${d.printedPageEnd})`
          : '';
      return `${d.label}${pageTxt}`;
    });

    simulation.on('tick', () => {
      linkElements.attr('d', (l) => {
        const s = l.source as ConceptMapNodeDatum;
        const t = l.target as ConceptMapNodeDatum;
        const sx = s.x || 0;
        const sy = s.y || 0;
        const tx = t.x || 0;
        const ty = t.y || 0;
        if (l.linkKind === 'hierarchy') {
          return `M${sx},${sy} L${tx},${ty}`;
        }
        const dx = tx - sx;
        const dy = ty - sy;
        const dr = Math.sqrt(dx * dx + dy * dy) * 1.4 || 1;
        return `M${sx},${sy} A${dr},${dr} 0 0,1 ${tx},${ty}`;
      });

      nodeGroup.attr('transform', (d) => `translate(${d.x || 0},${d.y || 0})`);
    });

    return () => {
      simulation.stop();
    };
  }, [graphData, layoutMode, searchQuery, height, onSelectNode]);

  const handleZoomStep = (factor: number) => {
    if (!svgRef.current || !zoomBehaviorRef.current) return;
    d3.select(svgRef.current)
      .transition()
      .duration(220)
      .call(zoomBehaviorRef.current.scaleBy, factor);
  };

  const handleResetView = () => {
    if (!svgRef.current || !zoomBehaviorRef.current) return;
    d3.select(svgRef.current)
      .transition()
      .duration(260)
      .call(
        zoomBehaviorRef.current.transform,
        d3.zoomIdentity.translate(0, 0).scale(layoutMode === 'tree' ? 0.78 : 0.92)
      );
  };

  const handleExportSvg = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const source = serializer.serializeToString(svgRef.current);
    const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `concept_map_${Date.now()}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const statsSummary = useMemo(() => {
    const chCount = graphData.nodes.filter((n) => n.nodeType === 'chapter').length;
    const unCount = graphData.nodes.filter((n) => n.nodeType === 'unit').length;
    const lsCount = graphData.nodes.filter((n) => n.nodeType === 'lesson').length;
    const relCount = graphData.links.filter((l) => l.linkKind !== 'hierarchy').length;
    return { chCount, unCount, lsCount, relCount };
  }, [graphData]);

  return (
    <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
      {/* Control Header */}
      <div className="p-4 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-black text-slate-900 font-cairo flex items-center gap-2">
            <Network className="w-5 h-5 text-sky-600" />
            الخريطة الذهنية التفاعلية للمنهج (D3 ConceptMap)
          </h3>
          <p className="text-[11px] text-slate-600 mt-0.5 font-medium">
            {statsSummary.chCount} فصول · {statsSummary.unCount} وحدات · {statsSummary.lsCount} دروس · {statsSummary.relCount} روابط مفاهيمية
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Layout switcher */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setLayoutMode('force')}
              className={cn(
                'px-2.5 py-1.5 rounded-md font-bold flex items-center gap-1.5 transition-colors',
                layoutMode === 'force'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <Network className="w-3.5 h-3.5" />
              شبكة حرة
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('tree')}
              className={cn(
                'px-2.5 py-1.5 rounded-md font-bold flex items-center gap-1.5 transition-colors',
                layoutMode === 'tree'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <GitBranch className="w-3.5 h-3.5" />
              شجرة هرمية
            </button>
          </div>

          {/* Chapter Filter */}
          <select
            aria-label="تصفية الخريطة الذهنية حسب الفصل"
            value={chapterFilter}
            onChange={(e) =>
              setChapterFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
            }
            className="border border-slate-200 rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700"
          >
            <option value="all">جميع الفصول ({chapters.length})</option>
            {chapters.map((ch) => (
              <option key={`${ch.order}_${ch.title}`} value={ch.order}>
                فصل {ch.order}: {ch.title}
              </option>
            ))}
          </select>

          {/* Search box */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث عن مفهوم أو درس..."
              className="pl-2 pr-8 py-1.5 border border-slate-200 rounded-lg bg-white text-xs w-44 focus:outline-none focus:ring-1 focus:ring-sky-500"
            />
          </div>

          <div className="flex items-center gap-1 border-r border-slate-200 pr-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => handleZoomStep(1.22)}
              title="تكبير"
              className="h-8 w-8 p-0"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => handleZoomStep(0.8)}
              title="تصغير"
              className="h-8 w-8 p-0"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleResetView}
              title="إعادة توسيط الخريطة"
              className="h-8 w-8 p-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleExportSvg}
              title="تصدير الخريطة SVG"
              className="h-8 px-2.5 text-xs font-bold gap-1"
            >
              <Download className="w-3.5 h-3.5" />
              SVG
            </Button>
          </div>
        </div>
      </div>

      {/* Main Split Canvas + Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        <div className="lg:col-span-8 relative bg-slate-50/40 border-b lg:border-b-0 lg:border-l border-slate-200">
          {chapters.length === 0 ? (
            <div
              style={{ height }}
              className="flex flex-col items-center justify-center text-slate-400 text-xs p-6 text-center"
            >
              <Network className="w-10 h-10 mb-2 text-slate-300" />
              <p className="font-bold text-slate-600">لا توجد فصول أو وحدات لعرضها في الخريطة الذهنية بعد.</p>
              <p className="mt-1">ارفع ملف PDF واستخرج الهيكل بـ Gemini AI أو اختر مادة تحتوي فصولاً.</p>
            </div>
          ) : (
            <svg
              ref={svgRef}
              width="100%"
              height={height}
              className="block w-full select-none"
              style={{
                backgroundImage:
                  'radial-gradient(circle at 1px 1px, #e2e8f0 1px, transparent 0)',
                backgroundSize: '22px 22px',
              }}
            />
          )}

          {/* Clean Typographic Legend Overlay */}
          <div className="flex flex-wrap items-center gap-4 px-4 py-2.5 border-t border-slate-200 bg-white text-[11px] text-slate-600">
            <span className="inline-flex items-center gap-1.5 font-bold">
              <span className="w-3 h-3 rounded-full bg-slate-900 inline-block" />
              المادة
            </span>
            <span className="inline-flex items-center gap-1.5 font-bold">
              <span className="w-3 h-3 rounded-full bg-sky-600 inline-block" />
              فصل
            </span>
            <span className="inline-flex items-center gap-1.5 font-bold">
              <span className="w-3 h-3 rounded-full bg-indigo-600 inline-block" />
              وحدة
            </span>
            <span className="inline-flex items-center gap-1.5 font-bold">
              <span className="w-3 h-3 rounded-full bg-emerald-600 inline-block" />
              درس
            </span>
            <span className="text-slate-300">|</span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-5 border-t-2 border-dashed border-amber-600 inline-block" />
              متطلب سابق
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-5 border-t-2 border-dashed border-sky-600 inline-block" />
              يبني على
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-5 border-t-2 border-dashed border-emerald-600 inline-block" />
              تطبيق عملي
            </span>
          </div>
        </div>

        {/* Selected Node Details Panel */}
        <div className="lg:col-span-4 p-4 bg-white space-y-4 overflow-y-auto" style={{ maxHeight: height + 40 }}>
          {!selectedNode ? (
            <div className="h-full flex flex-col justify-center items-center text-center text-xs text-slate-500 py-10 px-4">
              <BookOpen className="w-8 h-8 text-slate-300 mb-2" />
              <div className="font-bold text-slate-700">اضغط على أي عقدة في الخريطة</div>
              <p className="mt-1 leading-relaxed">
                يمكنك سحب العقد أو التكبير والتصغير أو النقر على أي فصل أو وحدة أو درس لاستعراض أهدافه وعلاقاته المفاهيمية.
              </p>
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="border-b border-slate-100 pb-3 space-y-1.5">
                <div className="text-[11px] font-bold text-slate-500 flex items-center gap-1.5">
                  {selectedNode.nodeType === 'chapter' ? (
                    <BookOpen className="w-3.5 h-3.5 text-sky-600" />
                  ) : selectedNode.nodeType === 'unit' ? (
                    <Layers className="w-3.5 h-3.5 text-indigo-600" />
                  ) : (
                    <FileText className="w-3.5 h-3.5 text-emerald-600" />
                  )}
                  <span>
                    {selectedNode.nodeType === 'root'
                      ? 'الجذر المنهجي'
                      : selectedNode.nodeType === 'chapter'
                      ? 'فصل دراسي'
                      : selectedNode.nodeType === 'unit'
                      ? 'وحدة تعليمية'
                      : 'درس منهجي'}
                  </span>
                  {selectedNode.printedPageStart && selectedNode.printedPageEnd && (
                    <span className="font-mono text-slate-600">
                      · ص {selectedNode.printedPageStart}–{selectedNode.printedPageEnd}
                    </span>
                  )}
                </div>

                <h4 className="text-sm font-black text-slate-900 font-cairo leading-snug">
                  {selectedNode.label}
                </h4>

                {selectedNode.description && (
                  <p className="text-slate-600 leading-relaxed">{selectedNode.description}</p>
                )}
              </div>

              {selectedNode.learningObjectives && selectedNode.learningObjectives.length > 0 && (
                <div className="space-y-1.5">
                  <div className="font-bold text-slate-800">الأهداف التعليمية المكتشفة:</div>
                  <ul className="space-y-1 list-disc pr-4 text-slate-700">
                    {selectedNode.learningObjectives.map((obj, idx) => (
                      <li key={idx}>{obj}</li>
                    ))}
                  </ul>
                </div>
              )}

              {selectedNode.keyConcepts && selectedNode.keyConcepts.length > 0 && (
                <div className="space-y-1.5">
                  <div className="font-bold text-slate-800">المفاهيم الأساسية:</div>
                  <div className="text-slate-700 font-medium leading-relaxed">
                    {selectedNode.keyConcepts.join(' · ')}
                  </div>
                </div>
              )}

              <div className="space-y-2 border-t border-slate-100 pt-3">
                <div className="font-bold text-slate-800 flex items-center gap-1.5">
                  <ArrowLeftRight className="w-3.5 h-3.5 text-sky-600" />
                  العلاقات والروابط ({selectedConnections.incoming.length + selectedConnections.outgoing.length})
                </div>

                {selectedConnections.incoming.length === 0 &&
                selectedConnections.outgoing.length === 0 ? (
                  <p className="text-slate-400">لا توجد روابط مسجلة لهذه العقدة.</p>
                ) : (
                  <div className="space-y-1.5">
                    {selectedConnections.incoming.map((item, idx) => (
                      <button
                        key={`in-${idx}`}
                        type="button"
                        onClick={() => item.node && setSelectedNode(item.node)}
                        className="w-full text-right p-2 rounded-lg border border-slate-200 hover:border-sky-300 bg-slate-50/70 transition-colors"
                      >
                        <div className="text-[10px] text-slate-500">
                          يرتبط من ({item.link.label || item.link.linkKind}):
                        </div>
                        <div className="font-bold text-slate-800 truncate">{item.node?.label}</div>
                      </button>
                    ))}
                    {selectedConnections.outgoing.map((item, idx) => (
                      <button
                        key={`out-${idx}`}
                        type="button"
                        onClick={() => item.node && setSelectedNode(item.node)}
                        className="w-full text-right p-2 rounded-lg border border-slate-200 hover:border-indigo-300 bg-indigo-50/30 transition-colors"
                      >
                        <div className="text-[10px] text-slate-500">
                          يؤدي إلى ({item.link.label || item.link.linkKind}):
                        </div>
                        <div className="font-bold text-slate-800 truncate">{item.node?.label}</div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
