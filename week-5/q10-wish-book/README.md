# 우리 가족 소원 풍등 ⭐

2027년 양의 해, 가족이 남긴 덕담이 밤하늘에 풍등으로 떠오르는 방명록입니다.

## 배포 주소

**[▶ 소원 풍등 띄우러 가기](https://family-wishes-neon.vercel.app)**

https://family-wishes-neon.vercel.app

## 할 수 있는 것

- 이름(12자까지)과 덕담(100자까지)을 쓰면 풍등이 되어 떠오릅니다.
- 받는 사람을 고르면 그 사람에게 어울리는 추천 문구를 넣을 수 있습니다.
- 글은 DB에 저장되어 새로고침해도 남아 있습니다.
- 내가 쓴 글은 글을 쓴 그 브라우저에서만 지울 수 있습니다.

> 이상한 소원은 절대로 이루어지지 않습니다.

## 만든 방법

| 파일 | 하는 일 |
|---|---|
| [index.html](index.html) | 화면 (React, Tailwind CSS) |
| [server.js](server.js) | 덕담을 저장하고 불러오는 서버 (Express) |
| [vercel.json](vercel.json) | Vercel 배포 설정 |

- DB: Supabase (PostgreSQL)
- 배포: Vercel
- DB 주소(`DATABASE_URL`)는 Vercel 환경변수에 넣었고, 화면 코드와 이 폴더에는 없습니다.

## 내 컴퓨터에서 실행하기

1. 이 폴더에 `.env` 파일을 만들고 `DATABASE_URL=내 Supabase DB 주소`를 적습니다.
2. `npm install`
3. `npm start`
4. http://localhost:3000 을 엽니다.
