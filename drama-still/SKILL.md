---
name: drama-still
description: fal.ai의 Seedream 5.5로 한국 드라마 톤(방송사 키비주얼·스틸 퀄리티)의 사진을 만든다. "드라마 스틸", "드라마톤 사진", "막장드라마 포스터", "키비주얼" 같은 요청이나 레퍼런스 드라마 사진과 같은 톤으로 이미지를 만들어 달라는 요청에 사용.
---

# 드라마톤 스틸 생성 (Seedream 5.5 · fal)

기본 모델: `bytedance/seedream/v5.5/text-to-image` (사용자가 다른 모델을 지정하면 `--model`로 바꾼다)
스크립트: 이 폴더의 `generate.py` · API 키: 프로젝트 루트 `.env`의 `FAL_KEY=` (git 제외됨, 값은 절대 출력·커밋하지 않기)

## 절차

1. **요청 파악** — 장르(막장·법정·로맨스·스릴러 등), 장면, 인물 수·관계, 제목 텍스트 유무, 비율(기본 16:9)을 정리한다. 레퍼런스 이미지가 있으면 직접 보고 톤을 분석한다: 조명 방향·색감 팔레트·공간 재질·구도(샷 크기)·타이포 배치.
2. **저작권·초상권 체크** — 레퍼런스에 실제 배우·방송사 로고·실제 드라마 제목이 있어도 그대로 따라 하지 않는다. 인물은 "original, fictional Korean actors", 제목은 가상, 방송사 로고 대신 "금토드라마"처럼 일반 표기만 쓴다. 레퍼런스 이미지를 편집 모델 입력으로 넣지 않는다(실제 인물 얼굴 복제 위험).
3. **출력 폴더 만들기** — 프로젝트 루트에 `<주제>_스틸/` 폴더를 만들고 그 안에 `prompt.txt`를 영어로 쓴다. 아래 순서를 따른다:
   1. 첫 줄: `Official key visual still for a Korean prime-time <장르> TV series, 16:9 landscape, shot like a high-end Korean broadcast drama poster photo.`
   2. **Scene** — 공간, 재질, 자연광 방향, 얕은 심도
   3. **Characters** — 인물마다 나이대·헤어·의상·소품·표정·위치 (모두 original, fictional)
   4. **Look** — `polished commercial photography, cinema lens, soft warm key light, natural skin tones, crisp detail, professional retouching, realistic, not illustrated` + 팔레트
   5. **Typography** (필요할 때만) — 위치, 한글 텍스트는 큰따옴표로 정확히, `No broadcaster logo, no other text, no watermark.`
4. **생성** — 프로젝트 루트에서 실행:
   ```
   python .claude/skills/drama-still/generate.py --prompt-file <주제>_스틸/prompt.txt --out <주제>_스틸/01_seedream55
   ```
   - 크기: `--size 2560x1440`(기본, 16:9) · 세로 포스터는 `--size 1440x2560`
   - 여러 장 비교: `--n 2~4` (파일명에 `_1`, `_2`가 붙음)
   - 다른 모델 비교 테스트가 필요하면 `--model fal-ai/nano-banana-pro` 등은 파라미터가 달라 이 스크립트로는 안 되므로 별도로 호출한다.
5. **결과 확인** — Read로 이미지를 직접 열어 확인한다: 한글 제목 오탈자·가려진 글자, 손·얼굴 왜곡, 레퍼런스 톤과의 차이, 장면 연출(예: 물 끼얹기)이 잘 보이는지.
6. **수정 반복** — 문제가 있으면 prompt.txt를 고쳐 `02_…`, `03_…`처럼 번호를 올려 다시 생성한다(이전 결과는 덮어쓰지 않는다).
7. **전달** — SendUserFile로 이미지를 보여 주고, 사용한 모델과 장단점(톤·연출·타이포)을 짧게 정리한다.
