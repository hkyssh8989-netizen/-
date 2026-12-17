# 🎬 비 오는 날, 보리를 만났다 | K-Drama 포스터 3종

3주차 퀘스트 1. 드라마 「비 오는 날, 보리를 만났다」의 무빙 포스터, 인터랙티브 포스터, 3D 포스터를 만들어 공식 홈페이지에 걸었어요. 모든 포스터에 드라마 제목과 카피가 들어 있어요.

> **카피:** 어쩌면 그날 구조된 건 보리가 아니라 나였을지도 모른다.

### 🌐 [홈페이지에서 포스터 3종 직접 보기](https://hkyssh8989-netizen.github.io/-/week-3/q1-drama-posters/)
영상이 재생되고, 우산을 씌우고, 3D 액자를 기울여 볼 수 있어요.

![포스터 3종 완성 화면](%ED%8F%AC%EC%8A%A4%ED%84%B0-%EC%99%84%EC%84%B1%ED%99%94%EB%A9%B4.jpg)

## 🎬 무빙 포스터 미리보기

![무빙 포스터: 지우가 내민 소시지를 보리가 다 받아먹는 8초 영상](%EB%AC%B4%EB%B9%99%ED%8F%AC%EC%8A%A4%ED%84%B0-%EB%AF%B8%EB%A6%AC%EB%B3%B4%EA%B8%B0.gif)

GitHub 화면에서 바로 움직이도록 영상을 GIF로 바꾼 미리보기예요. 원본 영상은 [`videos/bori-moving-poster.mp4`](videos/bori-moving-poster.mp4)예요.

## 포스터 3종

| 순서 | 포스터 | 내용 | 만든 방법 |
|---|---|---|---|
| 01 | 🎬 무빙 포스터 | 비 오는 밤 편의점 앞, 지우가 내민 소시지를 보리가 다 받아먹는 8초 영상 | AI 영상 생성(Kling) + 제목·카피 합성(ffmpeg) |
| 02 | ☂️ 인터랙티브 포스터 | 비 맞는 보리에게 우산을 3초 씌워 주면 스웨터와 목도리를 입은 보리가 거실에서 뛰어놀아요 | HTML · CSS · JavaScript (Canvas 빗줄기) |
| 03 | 📦 3D 포스터 | 입체 나무 액자 속 노을 지는 한강 산책. 기울이면 지우와 보리, 들풀, 은행잎이 층마다 다르게 움직여요 | **Three.js** (3D 장면 · 카메라 · 조명) |

## 폴더 안내

| 이름 | 내용 |
|---|---|
| [`index.html`](index.html) | 포스터 3종을 건 드라마 공식 홈페이지 |
| [`interactive-poster.html`](interactive-poster.html) | 인터랙티브 포스터 (우산 씌워 주기) |
| [`3d-poster.html`](3d-poster.html) | Three.js 3D 포스터 (마우스 · 끌기 · 휴대폰 기울이기) |
| [`videos/`](videos) | 무빙 포스터 영상(글자 있음 · 없음), 인터랙티브 포스터의 스웨터 보리 영상 |
| [`images/`](images) | 홈페이지 장면 사진, 포스터용 사진 (AI 생성) |
| [`images/3d/`](images/3d) | 3D 포스터 층 사진 3장과, 사진을 담은 `textures.js` |
| [`lib/three.min.js`](lib/three.min.js) | Three.js r159 (인터넷 없이도 3D가 되도록 폴더에 넣어 둠) |
| [`포스터-완성화면.jpg`](%ED%8F%AC%EC%8A%A4%ED%84%B0-%EC%99%84%EC%84%B1%ED%99%94%EB%A9%B4.jpg) | 위 완성 화면 캡처 |
| [`무빙포스터-미리보기.gif`](%EB%AC%B4%EB%B9%99%ED%8F%AC%EC%8A%A4%ED%84%B0-%EB%AF%B8%EB%A6%AC%EB%B3%B4%EA%B8%B0.gif) | GitHub에서 바로 움직이는 무빙 포스터 미리보기 (GIF) |

## 보는 방법

- **가장 쉬운 방법:** [홈페이지 주소](https://hkyssh8989-netizen.github.io/-/week-3/q1-drama-posters/)를 열어요. (GitHub Pages)
- 폴더를 내려받아 `index.html`을 더블클릭해도 홈페이지가 열려요.
- 3D 포스터는 마우스를 움직이거나 끌어서, 휴대폰에서는 기울여서 액자 속을 들여다보세요.
