
import { GoogleGenAI, Type } from "@google/genai";
import { AIAnalysis } from "../types";

const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

export async function analyzeFrame(base64Image: string): Promise<AIAnalysis> {
  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: "image/jpeg",
              data: base64Image
            }
          },
          {
            text: `Aja como o Cérebro de Visão do sistema PNSafe (Passagem de Nível Safe).
            
            MISSÃO DE TESTE (MINIATURAS):
            Detectar CARRINHOS DE BRINQUEDO/MINIATURAS (estilo Hot Wheels) cruzando a linha de segurança.
            
            REGRAS DE PRECISÃO:
            1. FOCO NO VEÍCULO: Identifique especificamente miniaturas de carros. Ignore mãos humanas que possam estar movendo o carrinho; foque apenas no objeto "carrinho".
            2. DESCARTE O CENÁRIO: Ignore estampas de tecidos, tapetes ou fundos. A miniatura deve ser o único objeto de interesse.
            3. ANÁLISE DE POSIÇÃO:
               - 'approaching': Carrinho entrando na zona superior/média.
               - 'at_stop_line': Carrinho posicionado sobre a linha vermelha (terço inferior).
               - 'crossing': Carrinho avançando além da linha em direção à borda inferior.
            4. RIGOR DE MOVIMENTO: Se o carrinho estiver estático sobre a linha, isMoving = false.
            5. DESCRIÇÃO: No campo vehicleType, descreva a cor e o estilo da miniatura (ex: "Carrinho Verde Esportivo", "Miniatura SUV Branca").

            Se não houver uma miniatura de veículo presente, retorne vehiclePresent: false.`
          }
        ]
      },
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            vehiclePresent: { 
              type: Type.BOOLEAN, 
              description: "True se uma miniatura de veículo for detectada no foco" 
            },
            status: { type: Type.STRING, enum: ['approaching', 'at_stop_line', 'crossing', 'gone'] },
            isMoving: { type: Type.BOOLEAN },
            vehicleType: { 
              type: Type.STRING, 
              description: "Cor e modelo da miniatura detectada" 
            }
          },
          required: ["vehiclePresent", "status", "isMoving"]
        }
      }
    });

    const result = JSON.parse(response.text || '{}');
    return result as AIAnalysis;
  } catch (error) {
    console.error("PNSafe API Error:", error);
    return { vehiclePresent: false, status: 'gone', isMoving: false };
  }
}
