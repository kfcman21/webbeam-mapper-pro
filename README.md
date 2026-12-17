# WebBeam Mapper Pro

브라우저 기반 프로젝션 매핑 도구 (WebGL2). 평면은 Corner Pin, 곡면은 N×M Mesh Warp로 영상을 맞춥니다.

- `index.html` 제어 창 / `output.html` 프로젝터 출력 창 (BroadcastChannel 동기화)
- 이미지·영상 업로드, 다각형 블랙 마스크(페더링), JSON/localStorage 프리셋
- 단축키: W 와이어프레임, G 가이드 숨김, M 모드 전환, Space 재생/정지, 방향키 미세 이동
- 정적 파일만 사용합니다. 로컬 실행은 `npx serve` 등으로 이 폴더를 서빙하세요.
