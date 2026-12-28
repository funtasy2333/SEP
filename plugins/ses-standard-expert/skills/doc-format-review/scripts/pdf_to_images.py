#!/usr/bin/env python3
"""
将 PDF 的指定页面转为 PNG 图片，用于辅助格式审查。
用法: python pdf_to_images.py <pdf_path> [--pages 1,2,3] [--dpi 200] [--output-dir ./]

依赖: pip install pdf2image --break-system-packages
系统依赖: apt install poppler-utils (提供 pdftoppm)
"""

import sys
import argparse
from pathlib import Path

try:
    from pdf2image import convert_from_path
except ImportError:
    print("ERROR: pdf2image 未安装。请运行:", file=sys.stderr)
    print("  pip install pdf2image --break-system-packages", file=sys.stderr)
    print("  apt install poppler-utils  # 如尚未安装", file=sys.stderr)
    sys.exit(1)


def main():
    parser = argparse.ArgumentParser(description="将 PDF 页面转为 PNG 图片")
    parser.add_argument("pdf_path", help="PDF 文件路径")
    parser.add_argument("--pages", default=None,
                        help="要转换的页码，逗号分隔（如 1,2,3）。默认转换前 5 页")
    parser.add_argument("--dpi", type=int, default=200,
                        help="输出分辨率，默认 200 DPI")
    parser.add_argument("--output-dir", default=None,
                        help="输出目录，默认与 PDF 同目录")
    args = parser.parse_args()

    pdf_path = Path(args.pdf_path)
    if not pdf_path.exists():
        print(f"ERROR: 文件不存在: {pdf_path}", file=sys.stderr)
        sys.exit(1)

    output_dir = Path(args.output_dir) if args.output_dir else pdf_path.parent
    output_dir.mkdir(parents=True, exist_ok=True)

    # 确定要转换的页码
    if args.pages:
        page_numbers = [int(p.strip()) for p in args.pages.split(",")]
    else:
        page_numbers = list(range(1, 6))  # 默认前 5 页

    stem = pdf_path.stem
    output_paths = []

    for page_num in page_numbers:
        try:
            images = convert_from_path(
                str(pdf_path),
                dpi=args.dpi,
                first_page=page_num,
                last_page=page_num,
            )
            if images:
                out_path = output_dir / f"{stem}_page{page_num}.png"
                images[0].save(str(out_path), "PNG")
                output_paths.append(str(out_path))
                print(f"已生成: {out_path}")
        except Exception as e:
            print(f"WARNING: 第 {page_num} 页转换失败: {e}", file=sys.stderr)

    if output_paths:
        print(f"\n共生成 {len(output_paths)} 张图片")
    else:
        print("WARNING: 未生成任何图片", file=sys.stderr)


if __name__ == "__main__":
    main()
