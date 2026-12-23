import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, FileArchive, FileCode2, FileText, Box } from 'lucide-react';
import {
  buildBinaryStl,
  buildIndividualSheetDxf,
  buildMasterNestingDxf,
  buildProfilesDxf,
  buildReadmeSpecs,
  triggerDownload,
} from '../cad/exporters';
import {
  MATERIAL_FINISHES,
  MaterialFinishId,
  WallModelData,
} from '../cad/types';

interface FabricationSpecsViewProps {
  model: WallModelData;
  materialId: MaterialFinishId;
  onExportZip: () => void;
  isExportingZip: boolean;
  onInspectSegment?: (segmentIndex: number) => void;
}

const DXF_LAYERS = [
  {
    name: 'SHEET_BOUNDARY',
    aci: 'ACI 8 (Gray)',
    swatch: '#71717A',
    purpose: 'Raw CNC sheet stock perimeter rectangle',
  },
  {
    name: 'CUT_OUTLINE',
    aci: 'ACI 7 (White/Black)',
    swatch: '#18181B',
    purpose: 'Closed outer profile CNC router cut polyline (through-cut)',
  },
  {
    name: 'ENGRAVE_FRONT_SIDE',
    aci: 'ACI 3 (Green)',
    swatch: '#15803D',
    purpose: 'Front/top-face V-carve engraved slat ID (9 mm text height)',
  },
  {
    name: 'ENGRAVE_BACK_SIDE',
    aci: 'ACI 5 (Blue)',
    swatch: '#2563EB',
    purpose: 'Back/flip-face engraved slat ID for double-sided indexing',
  },
  {
    name: 'ANNOTATION',
    aci: 'ACI 2 (Yellow)',
    swatch: '#CA8A04',
    purpose: 'Sheet index headers and part manifests (non-cutting reference)',
  },
];

export const FabricationSpecsView: React.FC<FabricationSpecsViewProps> = ({
  model,
  materialId,
  onExportZip,
  isExportingZip,
  onInspectSegment,
}) => {
  const [copied, setCopied] = useState(false);
  const [busyFile, setBusyFile] = useState<string | null>(null);

  const finish = MATERIAL_FINISHES[materialId];
  const { params, stats } = model;
  const estWeightKg = stats.totalVolumeM3 * finish.densityKgM3;
  const wInt = Math.round(params.wallW);
  const hInt = Math.round(params.wallH);
  const slInt = Math.round(params.sheetL);
  const swInt = Math.round(params.sheetW);

  const readmeText = useMemo(
    () => buildReadmeSpecs(model, materialId),
    [model, materialId]
  );

  const handleCopySpecs = async () => {
    try {
      await navigator.clipboard.writeText(readmeText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable in restricted iframe
    }
  };

  const handleDownloadStl = () => {
    setBusyFile('stl');
    window.setTimeout(() => {
      try {
        const buffer = buildBinaryStl(model);
        triggerDownload(
          new Blob([buffer], { type: 'application/octet-stream' }),
          `parametric_wave_wall_${wInt}x${hInt}mm.stl`
        );
      } finally {
        setBusyFile(null);
      }
    }, 10);
  };

  const handleDownloadProfiles = () => {
    setBusyFile('profiles');
    window.setTimeout(() => {
      try {
        const dxf = buildProfilesDxf(model);
        triggerDownload(
          new Blob([dxf], { type: 'application/dxf' }),
          `parametric_wave_profiles_${wInt}x${hInt}mm_${model.segments.length}pcs.dxf`
        );
      } finally {
        setBusyFile(null);
      }
    }, 10);
  };

  const handleDownloadMasterNest = () => {
    setBusyFile('nest');
    window.setTimeout(() => {
      try {
        const dxf = buildMasterNestingDxf(model);
        triggerDownload(
          new Blob([dxf], { type: 'application/dxf' }),
          `nesting_layout_${slInt}x${swInt}mm_${model.sheets.length}_sheets.dxf`
        );
      } finally {
        setBusyFile(null);
      }
    }, 10);
  };

  const handleDownloadReadme = () => {
    triggerDownload(
      new Blob([readmeText], { type: 'text/plain;charset=utf-8' }),
      'README_Specs.txt'
    );
  };

  const handleDownloadSingleSheet = (sheetIndex: number) => {
    const dxf = buildIndividualSheetDxf(model, sheetIndex);
    const numSheets = model.sheets.length;
    const fname = `sheet_${String(sheetIndex + 1).padStart(2, '0')}_of_${String(numSheets).padStart(2, '0')}_${slInt}x${swInt}mm.dxf`;
    triggerDownload(new Blob([dxf], { type: 'application/dxf' }), fname);
  };

  const estStlMb = ((84 + stats.estimatedTriangles * 50) / (1024 * 1024)).toFixed(1);

  return (
    <div className="h-full w-full overflow-y-auto bg-[#F4F4F1] text-zinc-900">
      <div className="max-w-6xl mx-auto px-6 py-8 flex flex-col gap-8">
        {/* Header Row */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-zinc-200 pb-6">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
              Fabrication Specification & CNC Deliverables
            </h1>
            <p className="text-sm text-zinc-600 mt-1">
              Production-ready geometry, interlocking sheet nesting, and dual-side engraving manifests for a {wInt} × {hInt} mm parametric wave wall.
            </p>
          </div>
          <button
            type="button"
            disabled={isExportingZip}
            onClick={onExportZip}
            className="flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-white bg-zinc-900 hover:bg-zinc-800 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <FileArchive className="w-4 h-4" />
            {isExportingZip ? 'Packaging ZIP...' : 'Download Full CNC ZIP Package'}
          </button>
        </div>

        {/* 4-Column Quantitative Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 bg-white border border-zinc-200 p-6">
          <div>
            <div className="text-xs text-zinc-500">Total Slat Columns & Parts</div>
            <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-zinc-900">
              {model.nSlats}{' '}
              <span className="text-sm font-normal text-zinc-500">
                / {stats.totalParts} pcs
              </span>
            </div>
            <div className="mt-1 text-xs text-zinc-500 font-mono tabular-nums">
              {model.nSplits} vertical piece(s) per column
            </div>
          </div>

          <div className="lg:border-l lg:border-zinc-100 lg:pl-6">
            <div className="text-xs text-zinc-500">Sheet Stock Required</div>
            <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-zinc-900">
              {stats.numSheets}{' '}
              <span className="text-sm font-normal text-zinc-500">sheets</span>
            </div>
            <div className="mt-1 text-xs text-zinc-500 font-mono tabular-nums">
              {slInt} × {swInt} mm · {stats.averageUtilizationPct.toFixed(1)}% avg yield
            </div>
          </div>

          <div className="lg:border-l lg:border-zinc-100 lg:pl-6">
            <div className="text-xs text-zinc-500">Total CNC Cut Path</div>
            <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-zinc-900">
              {stats.totalCutLengthM.toFixed(1)}{' '}
              <span className="text-sm font-normal text-zinc-500">m</span>
            </div>
            <div className="mt-1 text-xs text-zinc-500 font-mono tabular-nums">
              {stats.totalProfileAreaM2.toFixed(2)} m² net cut profile area
            </div>
          </div>

          <div className="lg:border-l lg:border-zinc-100 lg:pl-6">
            <div className="text-xs text-zinc-500">Net Timber Volume & Mass</div>
            <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums text-zinc-900">
              {estWeightKg.toFixed(0)}{' '}
              <span className="text-sm font-normal text-zinc-500">kg</span>
            </div>
            <div className="mt-1 text-xs text-zinc-500 font-mono tabular-nums">
              {stats.totalVolumeM3.toFixed(3)} m³ · {finish.name}
            </div>
          </div>
        </div>

        {/* Two-Column Main Specifications + Export Table */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Individual Deliverables */}
          <section className="lg:col-span-7 bg-white border border-zinc-200">
            <div className="px-6 py-4 border-b border-zinc-200">
              <h2 className="text-sm font-semibold text-zinc-900">
                Direct CAD & CNC File Exports
              </h2>
            </div>

            <div className="divide-y divide-zinc-100">
              <div className="px-6 py-4 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-medium text-zinc-900">
                    <Box className="w-4 h-4 text-zinc-500 shrink-0" />
                    <span className="truncate font-mono text-xs">
                      parametric_wave_wall_{wInt}x{hInt}mm.stl
                    </span>
                  </div>
                  <p className="text-xs text-zinc-500 mt-1">
                    Watertight binary 3D STL assembly including all {model.nSlats} slats{params.useCleats ? ` and ${model.cleatYsFull.length} French cleat rails` : ''} (~{estStlMb} MB).
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busyFile === 'stl'}
                  onClick={handleDownloadStl}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  {busyFile === 'stl' ? 'Building...' : 'Download STL'}
                </button>
              </div>

              <div className="px-6 py-4 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-medium text-zinc-900">
                    <FileCode2 className="w-4 h-4 text-zinc-500 shrink-0" />
                    <span className="truncate font-mono text-xs">
                      nesting_layout_{slInt}x{swInt}mm_{stats.numSheets}_sheets.dxf
                    </span>
                  </div>
                  <p className="text-xs text-zinc-500 mt-1">
                    Master R12 DXF with all {stats.numSheets} interlocking sheets laid out in a 4-column grid with annotations.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busyFile === 'nest'}
                  onClick={handleDownloadMasterNest}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  {busyFile === 'nest' ? 'Building...' : 'Download DXF'}
                </button>
              </div>

              <div className="px-6 py-4 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-medium text-zinc-900">
                    <FileCode2 className="w-4 h-4 text-zinc-500 shrink-0" />
                    <span className="truncate font-mono text-xs">
                      parametric_wave_profiles_{wInt}x{hInt}mm_{stats.totalParts}pcs.dxf
                    </span>
                  </div>
                  <p className="text-xs text-zinc-500 mt-1">
                    Sequential 2D R12 DXF profiles for all {stats.totalParts} segments with dual-side engraved slat IDs.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busyFile === 'profiles'}
                  onClick={handleDownloadProfiles}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  {busyFile === 'profiles' ? 'Building...' : 'Download DXF'}
                </button>
              </div>

              <div className="px-6 py-4 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-medium text-zinc-900">
                    <FileText className="w-4 h-4 text-zinc-500 shrink-0" />
                    <span className="truncate font-mono text-xs">
                      README_Specs.txt
                    </span>
                  </div>
                  <p className="text-xs text-zinc-500 mt-1">
                    Plain-text shop-floor fabrication summary, cleat elevations, and DXF layer guide.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleDownloadReadme}
                  className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download TXT
                </button>
              </div>
            </div>
          </section>

          {/* DXF Layer Specification */}
          <section className="lg:col-span-5 bg-white border border-zinc-200">
            <div className="px-6 py-4 border-b border-zinc-200">
              <h2 className="text-sm font-semibold text-zinc-900">
                R12 DXF CAM Layer Map
              </h2>
            </div>
            <div className="divide-y divide-zinc-100">
              {DXF_LAYERS.map((layer) => (
                <div key={layer.name} className="px-6 py-3.5 flex items-start gap-3">
                  <span
                    className="mt-1 w-3 h-3 rounded-[2px] shrink-0 border border-black/15"
                    style={{ backgroundColor: layer.swatch }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-2">
                      <span className="text-xs font-mono font-semibold text-zinc-900">
                        {layer.name}
                      </span>
                      <span className="text-[11px] font-mono text-zinc-400">
                        {layer.aci}
                      </span>
                    </div>
                    <p className="text-xs text-zinc-600 mt-0.5">{layer.purpose}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Plain-Text Shop Summary Preview */}
        <section className="bg-white border border-zinc-200">
          <div className="px-6 py-3.5 border-b border-zinc-200 flex items-center justify-between gap-4">
            <h2 className="text-sm font-semibold text-zinc-900">
              Shop Fabrication Manifest (README_Specs.txt)
            </h2>
            <button
              type="button"
              onClick={handleCopySpecs}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:text-zinc-900 bg-zinc-100 hover:bg-zinc-200 rounded-md transition-colors whitespace-nowrap"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-700" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copy Text
                </>
              )}
            </button>
          </div>
          <pre className="p-6 text-xs font-mono leading-relaxed text-zinc-800 overflow-x-auto bg-zinc-50/60">
            {readmeText}
          </pre>
        </section>

        {/* Individual Sheet Cut List */}
        <section className="bg-white border border-zinc-200 overflow-hidden">
          <div className="px-6 py-4 border-b border-zinc-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-zinc-900">
                Individual Sheet Cut List
              </h2>
              <p className="text-xs text-zinc-500 mt-0.5">
                {stats.numSheets} raw sheets ({slInt} × {swInt} mm) · Click any slat code to inspect its cutting profile
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-zinc-500">
              {stats.totalParts} total parts
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50/70 text-[11px] font-medium text-zinc-500">
                  <th className="py-2.5 px-5 whitespace-nowrap">Sheet</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">Parts</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Yield</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">Cut Path</th>
                  <th className="py-2.5 px-4">Nested Slat IDs</th>
                  <th className="py-2.5 px-5 whitespace-nowrap text-right">Export</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {model.sheets.map((sheet) => {
                  const cutPathM =
                    sheet.items.reduce((sum, it) => sum + it.seg.perimeterMm, 0) /
                    1000;
                  return (
                    <tr
                      key={sheet.sheetIndex}
                      className="hover:bg-zinc-50/80 transition-colors"
                    >
                      <td className="py-3 px-5 font-mono font-semibold tabular-nums text-zinc-900 whitespace-nowrap">
                        Sheet {String(sheet.sheetIndex + 1).padStart(2, '0')} /{' '}
                        {String(stats.numSheets).padStart(2, '0')}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-zinc-700 text-right whitespace-nowrap">
                        {sheet.items.length} pcs
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <div className="w-16 h-1.5 bg-zinc-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-zinc-800 rounded-full"
                              style={{
                                width: `${Math.min(100, sheet.utilizationPct)}%`,
                              }}
                            />
                          </div>
                          <span className="font-mono tabular-nums text-zinc-700">
                            {sheet.utilizationPct.toFixed(1)}%
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-zinc-700 text-right whitespace-nowrap">
                        {cutPathM.toFixed(1)} m
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap gap-x-2 gap-y-1 font-mono text-[11px]">
                          {sheet.items.map((it) =>
                            onInspectSegment ? (
                              <button
                                key={it.seg.code}
                                type="button"
                                onClick={() => onInspectSegment(it.seg.index)}
                                className="text-zinc-700 hover:text-amber-800 hover:underline transition-colors"
                              >
                                {it.seg.code}
                              </button>
                            ) : (
                              <span key={it.seg.code} className="text-zinc-700">
                                {it.seg.code}
                              </span>
                            )
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleDownloadSingleSheet(sheet.sheetIndex)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200 rounded transition-colors"
                        >
                          <Download className="w-3 h-3" />
                          DXF
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};
