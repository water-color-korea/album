# 여행 사진첩 (album)

여행 사진을 장소·시간·테마별로 직접 나누고, TV에서 볼 MP4 영상으로 만드는 사이트입니다.

| 화면 | 주소 |
|---|---|
| 어르신이 쓰는 화면 | https://album.go-on.kr |
| 관리자 | https://album.go-on.kr/admin |

## 처음 설치 (서버 PC)
```
cd /d C:\mydream
git clone https://github.com/water-color-korea/album.git
```
통합서버에 등록한 뒤 시작하면 `.env` 가 자동으로 만들어집니다. 메모장으로 열어 관리자 비밀번호를 확인하세요.
직접 켤 때는 `start.bat`, 업데이트는 `update.bat` 입니다.

## 통합서버 등록 정보
이름 `여행 사진첩` / 폴더 `C:\mydream\album` / 실행 `npm start` / 포트 `4870`
상태확인 `http://localhost:4870/healthz` / 설치 `npm install --omit=dev --no-audit --no-fund`

Cloudflare 터널 `mulsek`: `album.go-on.kr` → `http://localhost:4870`

## 설정 (.env)
| 이름 | 뜻 |
|---|---|
| PORT | 서버 포트 (4870) |
| ADMIN_PASSWORD | 관리자 비밀번호 |
| DATA_DIR | 사진·영상 저장 폴더 (data) |
| FFMPEG_PATH | 영상 변환기를 직접 지정할 때만 |

## 알아둘 점
- [내 사진 폴더 열기]는 컴퓨터 사진을 화면에만 보여 줍니다. 묶음에 넣은 사진만 서버로 올라갑니다. (크롬·엣지 권장)
- 어르신 화면은 비밀번호가 없습니다. 주소를 아는 사람은 누구나 사진을 보고 고칠 수 있습니다.
- 사진은 긴 쪽 2560픽셀로 줄여 저장합니다. 원본 보관용이 아니니 원본은 따로 두세요.
- 지운 사진과 앨범은 30일 뒤 완전히 정리됩니다. 영상은 앨범마다 최근 3개만 남습니다.
- 영상: 1920×1080, 초당 30장, H.264 + AAC, MP4
- 기본 음악 3곡은 `tools/make_music.py` 로 직접 합성한 곡입니다.
