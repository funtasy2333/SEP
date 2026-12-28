#!/usr/bin/env python3
"""
从 .docx 文件中提取全部格式信息，输出 JSON 格式的审查数据。
用法: python extract_format.py <docx_path>
"""

import sys
import json
import re
from pathlib import Path

try:
    from docx import Document
    from docx.shared import Pt, Cm, Mm, Inches, Emu
    from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
    from docx.enum.table import WD_TABLE_ALIGNMENT
except ImportError:
    print("ERROR: python-docx 未安装。请运行: pip install python-docx --break-system-packages", file=sys.stderr)
    sys.exit(1)


def emu_to_mm(emu):
    """将 EMU 转换为毫米"""
    if emu is None:
        return None
    return round(emu / 914400 * 25.4, 1)


def twips_to_mm(twips):
    """将 twips（1/1440 英寸）转换为毫米"""
    if twips is None:
        return None
    return round(twips / 1440 * 25.4, 1)


def emu_to_pt(emu):
    """将 EMU 转换为磅"""
    if emu is None:
        return None
    return round(emu / 12700, 1)


def pt_to_chuHao(pt_value):
    """将磅值转换为中文字号名称（近似匹配）"""
    mapping = {
        42: "初号", 36: "小初",
        26: "一号", 24: "小一",
        22: "二号", 18: "小二",
        16: "三号", 15: "小三",
        14: "四号", 12: "小四",
        10.5: "五号", 9: "小五",
        7.5: "六号", 6.5: "小六",
        5.5: "七号", 5: "八号",
    }
    if pt_value is None:
        return None
    # 找最接近的字号
    closest = min(mapping.keys(), key=lambda x: abs(x - pt_value))
    if abs(closest - pt_value) < 0.5:
        return f"{mapping[closest]}({closest}pt)"
    return f"{pt_value}pt"


def get_alignment_name(paragraph):
    """获取对齐方式的中文名，兼容旧版 .doc 转换后的非标准值"""
    try:
        alignment = paragraph.paragraph_format.alignment
        if alignment is None:
            return "未设置（继承样式）"
        mapping = {
            WD_ALIGN_PARAGRAPH.LEFT: "左对齐",
            WD_ALIGN_PARAGRAPH.CENTER: "居中",
            WD_ALIGN_PARAGRAPH.RIGHT: "右对齐",
            WD_ALIGN_PARAGRAPH.JUSTIFY: "两端对齐",
            WD_ALIGN_PARAGRAPH.DISTRIBUTE: "分散对齐",
        }
        return mapping.get(alignment, str(alignment))
    except (ValueError, KeyError):
        # .doc 转换后可能包含非标准对齐值（如 'start', 'end'）
        pPr = paragraph._element.find('.//{http://schemas.openxmlformats.org/wordprocessingml/2006/main}jc')
        if pPr is not None:
            raw_val = pPr.get('{http://schemas.openxmlformats.org/wordprocessingml/2006/main}val')
            fallback_map = {
                'start': '左对齐', 'end': '右对齐',
                'left': '左对齐', 'right': '右对齐',
                'center': '居中', 'both': '两端对齐',
                'distribute': '分散对齐',
            }
            return fallback_map.get(raw_val, f"未知({raw_val})")
        return "未设置（继承样式）"


def get_first_line_indent(para, pf):
    """
    提取首行缩进信息，兼容两种设置方式：
    - firstLine：XML 中的原始单位为 twips（1440 twips = 1 英寸）；回退属性 pf.first_line_indent 为 EMU
    - firstLineChars：以字符数为单位（如 200 = 2字符），常见于中文文档
    python-docx 只读 firstLine，会漏掉 firstLineChars，所以需要直接读 XML。
    """
    result = {"value": None, "unit": None, "raw": None}

    # 先尝试读 XML 中的 firstLineChars（优先，因为这是中文文档常用的方式）
    ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
    pPr = para._element.find(f'{{{ns}}}pPr')
    if pPr is not None:
        ind = pPr.find(f'{{{ns}}}ind')
        if ind is not None:
            chars = ind.get(f'{{{ns}}}firstLineChars')
            if chars is not None:
                char_count = int(chars) / 100  # 200 = 2字符
                result["value"] = char_count
                result["unit"] = "字符"
                result["raw"] = f"firstLineChars={chars}"
                return result

            fl = ind.get(f'{{{ns}}}firstLine')
            if fl is not None:
                mm_val = twips_to_mm(int(fl))
                result["value"] = mm_val
                result["unit"] = "mm"
                result["raw"] = f"firstLine={fl}"
                return result

    # 回退到 python-docx 的属性（单位为 EMU）
    if pf.first_line_indent is not None:
        mm_val = emu_to_mm(pf.first_line_indent)
        result["value"] = mm_val
        result["unit"] = "mm"
        return result

    return result


def get_line_spacing_info(paragraph_format):
    """获取行距信息"""
    pf = paragraph_format
    result = {}
    if pf.line_spacing is not None:
        if pf.line_spacing_rule is not None:
            rule_val = pf.line_spacing_rule
            # 处理枚举值——可能是 WD_LINE_SPACING 枚举对象、整数或字符串
            rule_map_enum = {
                WD_LINE_SPACING.SINGLE: "单倍行距",
                WD_LINE_SPACING.ONE_POINT_FIVE: "1.5倍行距",
                WD_LINE_SPACING.DOUBLE: "双倍行距",
                WD_LINE_SPACING.AT_LEAST: "最小值",
                WD_LINE_SPACING.EXACTLY: "固定值",
                WD_LINE_SPACING.MULTIPLE: "多倍行距",
            }
            rule_map_str = {
                "SINGLE": "单倍行距",
                "ONE_POINT_FIVE": "1.5倍行距",
                "DOUBLE": "双倍行距",
                "AT_LEAST": "最小值",
                "EXACTLY": "固定值",
                "MULTIPLE": "多倍行距",
            }
            rule_map_int = {
                0: "单倍行距",
                1: "1.5倍行距",
                2: "双倍行距",
                3: "最小值",
                4: "固定值",
                5: "多倍行距",
            }
            rule_name = getattr(rule_val, "name", None) or str(rule_val).replace("WD_LINE_SPACING.", "").split(" ")[0]
            if rule_val in rule_map_enum:
                result["rule"] = rule_map_enum[rule_val]
            elif rule_name in rule_map_str:
                result["rule"] = rule_map_str[rule_name]
            elif isinstance(rule_val, int) and rule_val in rule_map_int:
                result["rule"] = rule_map_int[rule_val]
            else:
                result["rule"] = f"{rule_name}"

        if isinstance(pf.line_spacing, (int, float)) and pf.line_spacing < 10:
            result["value"] = f"{pf.line_spacing}倍"
        else:
            # 固定值/最小值，单位是 EMU 或 Pt
            pt_val = emu_to_pt(pf.line_spacing) if pf.line_spacing > 1000 else pf.line_spacing
            result["value"] = f"{pt_val}磅"
    else:
        result["rule"] = "未设置（继承样式）"
    return result


def extract_page_setup(doc):
    """提取页面设置信息"""
    sections = []
    for i, section in enumerate(doc.sections):
        sec_info = {
            "section_index": i,
            "page_width_mm": emu_to_mm(section.page_width),
            "page_height_mm": emu_to_mm(section.page_height),
            "top_margin_mm": emu_to_mm(section.top_margin),
            "bottom_margin_mm": emu_to_mm(section.bottom_margin),
            "left_margin_mm": emu_to_mm(section.left_margin),
            "right_margin_mm": emu_to_mm(section.right_margin),
            "header_distance_mm": emu_to_mm(section.header_distance),
            "footer_distance_mm": emu_to_mm(section.footer_distance),
            "orientation": "横向" if section.orientation else "纵向",
        }
        # 纸张大小判断
        w, h = sec_info["page_width_mm"], sec_info["page_height_mm"]
        if w and h:
            if abs(w - 210) < 3 and abs(h - 297) < 3:
                sec_info["paper_size"] = "A4"
            elif abs(w - 297) < 3 and abs(h - 420) < 3:
                sec_info["paper_size"] = "A3"
            elif abs(w - 216) < 3 and abs(h - 279) < 3:
                sec_info["paper_size"] = "Letter"
            else:
                sec_info["paper_size"] = f"自定义({w}×{h}mm)"
        sections.append(sec_info)
    return sections


def extract_paragraph_info(para, index):
    """提取单个段落的格式信息"""
    pf = para.paragraph_format
    # 提取首行缩进——兼容 XML firstLine（twips）、firstLineChars（字符数）与 pf.first_line_indent（EMU）
    first_indent_info = get_first_line_indent(para, pf)

    info = {
        "index": index,
        "text_preview": para.text[:80] + ("..." if len(para.text) > 80 else ""),
        "style_name": para.style.name if para.style else None,
        "alignment": get_alignment_name(para),
        "line_spacing": get_line_spacing_info(pf),
        "space_before_pt": emu_to_pt(pf.space_before) if pf.space_before else None,
        "space_after_pt": emu_to_pt(pf.space_after) if pf.space_after else None,
        "first_line_indent": first_indent_info,
        "left_indent_mm": emu_to_mm(pf.left_indent) if pf.left_indent else None,
        "runs": [],
    }

    # 检测标题级别
    if para.style and para.style.name.startswith("Heading"):
        try:
            info["heading_level"] = int(para.style.name.replace("Heading ", "").replace("Heading", "0"))
        except ValueError:
            info["heading_level"] = 0

    # 提取每个 run 的格式
    for run in para.runs:
        run_info = {
            "text_preview": run.text[:50] if run.text else "",
            "font_name": run.font.name,
            "font_name_east_asia": None,
            "font_size_pt": run.font.size / 12700 if run.font.size else None,
            "bold": run.font.bold,
            "italic": run.font.italic,
            "underline": run.font.underline is not None and run.font.underline is not False,
            "color": str(run.font.color.rgb) if run.font.color and run.font.color.rgb else None,
        }
        # 尝试读取东亚字体
        rPr = run._element.find('.//{http://schemas.openxmlformats.org/wordprocessingml/2006/main}rFonts')
        if rPr is not None:
            ea = rPr.get('{http://schemas.openxmlformats.org/wordprocessingml/2006/main}eastAsia')
            if ea:
                run_info["font_name_east_asia"] = ea

        if run_info["font_size_pt"]:
            run_info["font_size_chuHao"] = pt_to_chuHao(run_info["font_size_pt"])

        info["runs"].append(run_info)

    return info


def extract_headers_footers(doc):
    """提取页眉页脚信息"""
    result = []
    for i, section in enumerate(doc.sections):
        sec_info = {"section_index": i, "header": None, "footer": None}

        # 页眉
        if section.header and not section.header.is_linked_to_previous:
            header_texts = []
            for para in section.header.paragraphs:
                if para.text.strip():
                    header_texts.append({
                        "text": para.text.strip(),
                        "alignment": get_alignment_name(para),
                        "font_info": [
                            {"font": r.font.name, "size_pt": r.font.size / 12700 if r.font.size else None}
                            for r in para.runs if r.text.strip()
                        ]
                    })
            if header_texts:
                sec_info["header"] = header_texts

        # 页脚
        if section.footer and not section.footer.is_linked_to_previous:
            footer_texts = []
            for para in section.footer.paragraphs:
                text = para.text.strip()
                # 检测页码域
                has_page_field = False
                for run in para.runs:
                    xml_str = run._element.xml
                    if 'w:fldChar' in xml_str or 'PAGE' in xml_str:
                        has_page_field = True
                        break
                if not has_page_field:
                    # 检查段落级别的域
                    para_xml = para._element.xml
                    if 'PAGE' in para_xml or 'w:fldSimple' in para_xml:
                        has_page_field = True

                footer_texts.append({
                    "text": text if text else "(可能包含页码域)",
                    "alignment": get_alignment_name(para),
                    "has_page_number_field": has_page_field,
                })
            if footer_texts:
                sec_info["footer"] = footer_texts

        result.append(sec_info)
    return result


def extract_tables(doc):
    """提取表格格式信息"""
    tables = []
    for i, table in enumerate(doc.tables):
        tbl_info = {
            "table_index": i,
            "rows": len(table.rows),
            "columns": len(table.columns),
            "alignment": str(table.alignment) if table.alignment else "未设置",
            "first_row_preview": [],
        }
        # 第一行预览（通常是表头）
        if table.rows:
            for cell in table.rows[0].cells:
                cell_text = cell.text.strip()[:30]
                tbl_info["first_row_preview"].append(cell_text)

        # 检查边框（通过 XML）
        tbl_xml = table._tbl.xml
        tbl_info["has_borders"] = 'w:tblBorders' in tbl_xml

        tables.append(tbl_info)
    return tables


def extract_punctuation_issues(doc):
    """检查标点符号问题"""
    issues = []
    cn_puncts = set("，。！？；：、""''（）【】《》—…·")
    en_puncts = set(",.!?;:\"'()[]<>-")

    for i, para in enumerate(doc.paragraphs):
        text = para.text
        if not text.strip():
            continue

        # 检测中英文标点混用
        has_cn = bool(re.search(r'[一-鿿]', text))
        if has_cn:
            # 在中文文本中查找英文标点
            en_punct_found = []
            for j, ch in enumerate(text):
                if ch in en_puncts:
                    # 检查前后是否有中文字符
                    before = text[j-1] if j > 0 else ''
                    after = text[j+1] if j < len(text)-1 else ''
                    if re.search(r'[一-鿿]', before + after):
                        en_punct_found.append(ch)

            if en_punct_found:
                issues.append({
                    "paragraph_index": i,
                    "text_preview": text[:60],
                    "issue": f"中文语境中使用了英文标点: {', '.join(set(en_punct_found))}",
                    "english_puncts_found": list(set(en_punct_found)),
                })

    return issues


def extract_font_summary(doc):
    """汇总文档中使用的所有字体和字号"""
    fonts = {}
    sizes = {}
    for para in doc.paragraphs:
        for run in para.runs:
            if run.font.name:
                fonts[run.font.name] = fonts.get(run.font.name, 0) + len(run.text)
            # 东亚字体
            rPr = run._element.find('.//{http://schemas.openxmlformats.org/wordprocessingml/2006/main}rFonts')
            if rPr is not None:
                ea = rPr.get('{http://schemas.openxmlformats.org/wordprocessingml/2006/main}eastAsia')
                if ea:
                    fonts[ea] = fonts.get(ea, 0) + len(run.text)
            if run.font.size:
                pt = round(run.font.size / 12700, 1)
                key = pt_to_chuHao(pt)
                sizes[key] = sizes.get(key, 0) + len(run.text)
    return {
        "fonts_by_char_count": dict(sorted(fonts.items(), key=lambda x: -x[1])),
        "sizes_by_char_count": dict(sorted(sizes.items(), key=lambda x: -x[1])),
    }


def extract_date_formats(doc):
    """检查文档中的日期格式"""
    dates_found = []
    patterns = [
        (r'\d{4}年\d{1,2}月\d{1,2}日', "YYYY年M月D日"),
        (r'\d{4}-\d{2}-\d{2}', "YYYY-MM-DD"),
        (r'\d{4}/\d{2}/\d{2}', "YYYY/MM/DD"),
        (r'\d{4}\.\d{2}\.\d{2}', "YYYY.MM.DD"),
        (r'\d{2}/\d{2}/\d{4}', "MM/DD/YYYY"),
    ]
    for i, para in enumerate(doc.paragraphs):
        for pattern, fmt_name in patterns:
            matches = re.findall(pattern, para.text)
            for m in matches:
                dates_found.append({
                    "paragraph_index": i,
                    "date_text": m,
                    "format": fmt_name,
                    "context": para.text.strip()[:80],
                })
    return dates_found


def main():
    if len(sys.argv) < 2:
        print("用法: python extract_format.py <docx文件路径>", file=sys.stderr)
        sys.exit(1)

    docx_path = sys.argv[1]
    if not Path(docx_path).exists():
        print(f"ERROR: 文件不存在: {docx_path}", file=sys.stderr)
        sys.exit(1)

    doc = Document(docx_path)

    # 只输出前30个段落的详细信息，避免输出过长
    max_paragraphs = 30
    paragraphs = []
    for i, para in enumerate(doc.paragraphs):
        if i >= max_paragraphs:
            break
        if para.text.strip():  # 跳过空段落
            paragraphs.append(extract_paragraph_info(para, i))

    total_paragraphs = len(doc.paragraphs)
    non_empty = sum(1 for p in doc.paragraphs if p.text.strip())

    result = {
        "file": str(docx_path),
        "total_paragraphs": total_paragraphs,
        "non_empty_paragraphs": non_empty,
        "paragraphs_shown": min(max_paragraphs, non_empty),
        "page_setup": extract_page_setup(doc),
        "headers_footers": extract_headers_footers(doc),
        "paragraphs": paragraphs,
        "tables": extract_tables(doc),
        "font_summary": extract_font_summary(doc),
        "punctuation_issues": extract_punctuation_issues(doc),
        "date_formats": extract_date_formats(doc),
    }

    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
