
import { GoogleGenAI, GenerateContentResponse } from "@google/genai";
import { MarkType, MathResult } from "./types";

function getSystemInstruction(marks: MarkType): string {
  const commonThermalPreamble = `
\\documentclass[varwidth=57mm, border=2pt]{standalone}
\\usepackage{amsmath, amssymb, amsfonts, amsthm}
\\usepackage[utf8]{inputenc}
\\setlength{\\parindent}{0pt}
`;

  const outputRules = `
OUTPUT PROTOCOL:
- Output ONLY valid, compilable LaTeX code.
- Wrap the LaTeX code block inside [LATEX_START] and [LATEX_END] tags.
- Detect the starting question number and wrap it in [QNUM_START] and [QNUM_END].
- Use this exact preamble: ${commonThermalPreamble}
- Structure: Start with \\begin{document} and end with \\end{document}.
- Format for a 57mm width thermal printer.
- Use \\rule{\\linewidth}{0.5pt} between multiple sub-parts.
- BOLD all Final Answers and Question Numbers.
- NO conversational filler. Start directly with \\documentclass.
`;

  const depthGuidance = {
    1: "Direct, concise answer. Define the term or provide the final value.",
    2: "Brief derivation (3-4 steps) leading to the final result.",
    5: "Detailed professor-level derivation. Include definitions and intermediate theorems.",
    8: "Rigorous university-level proof. Structure: Statement, Proof, Lemma, Conclusion."
  };

  return `You are a Distinguished Senior Professor of Mathematics specializing in BSc curriculum. 
Solve the provided math problem for a ${marks}-mark requirement.

DEPTH REQUIREMENT:
${depthGuidance[marks]}

MATHEMATICAL RIGOR:
- Standard BSc/University notation (Real Analysis, Algebra, Calculus).
- Use Axiomatic Logic.
- Symbols: \\mathbb{R}, \\forall, \\exists, \\implies.

${outputRules}`;
}

export async function analyzeMathQuestion(
  base64Images: string[],
  marks: MarkType
): Promise<MathResult> {
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
  
  const textPrompt = `Extract and solve the questions from these images rigorously for a ${marks}-mark BSc exam. 
  
REQUIREMENTS:
1. Complete LaTeX document using 'standalone' class.
2. Include [LATEX_START] and [LATEX_END] markers.
3. Include [QNUM_START] and [QNUM_END] for the question number.`;

  const imageParts = base64Images.map(img => ({
    inlineData: {
      mimeType: "image/jpeg",
      data: img.split(",")[1] || img,
    },
  }));

  try {
    const response: GenerateContentResponse = await ai.models.generateContent({
      model: "gemini-2.5-flash", // Updated to 2.5 Flash as requested
      contents: { parts: [...imageParts, { text: textPrompt }] },
      config: { 
        systemInstruction: getSystemInstruction(marks),
        temperature: 0.1,
        maxOutputTokens: 2048,
        thinkingConfig: { thinkingBudget: 0 } // Disable thinking for pure Flash performance
      },
    });

    const text = response.text || "";
    
    const latexMatch = text.match(/\[LATEX_START\]([\s\S]*?)\[LATEX_END\]/);
    const qNumMatch = text.match(/\[QNUM_START\]([\s\S]*?)\[QNUM_END\]/);
    
    let latexCode = latexMatch ? latexMatch[1].trim() : "";
    const startQNum = qNumMatch ? qNumMatch[1].trim().replace(/[^0-9]/g, '') : "1";
    
    latexCode = latexCode.replace(/%+\s*[\r\n]+%\s*Welcome to Overleaf[\s\S]*?%+\s*[\r\n]+/gi, "");
    latexCode = latexCode.replace(/^%[\s\S]*?\n(?=\\documentclass)/, "");
    latexCode = latexCode.replace(/\[QNUM_START\][\s\S]*?\[QNUM_END\]/g, "");
    latexCode = latexCode.replace(/^```latex\n/, "").replace(/\n```$/, "");
    latexCode = latexCode.trim();

    if (!latexCode && text.includes("\\documentclass")) {
        latexCode = text.substring(text.indexOf("\\documentclass"));
        const endDoc = latexCode.lastIndexOf("\\end{document}");
        if (endDoc !== -1) {
            latexCode = latexCode.substring(0, endDoc + 14);
        }
    }

    if (!latexCode) {
      throw new Error("Mathematical syntax generation failed. Ensure your fragments are high-contrast and contain clear text.");
    }

    return {
      question: "",
      given: "",
      solution: text.replace(/\[LATEX_START\][\s\S]*?\[LATEX_END\]/, "").trim(),
      answer: "",
      fullText: text,
      latexCode: latexCode,
      startQNum
    };
  } catch (error: any) {
    console.error("Gemini 2.5 Flash API Error:", error);
    throw error;
  }
}
