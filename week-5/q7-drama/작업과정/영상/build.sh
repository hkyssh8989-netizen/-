#!/bin/bash
# 신1~3을 잇고 마지막 화면을 어둡게 멈춘 뒤 자막과 제목을 넣어 ../../drama.mp4 를 만든다
ffmpeg -v error -y -i 신1.mp4 -i 신2.mp4 -i 신3.mp4 -f lavfi -t 4 -i "aevalsrc='0.55*exp(-1.6*t)*sin(2*PI*(48*t+6*(1-exp(-9*t))))+0.07*(1-exp(-2*t))*(sin(2*PI*110*t)+0.8*sin(2*PI*130.81*t)+0.7*sin(2*PI*164.81*t))*min(1,(4-t)/1.5)':s=44100:c=stereo" -filter_complex "
[0:v]trim=end_frame=121,setpts=PTS-STARTPTS[a];[1:v]trim=end_frame=121,setpts=PTS-STARTPTS[b];
[2:v]trim=end_frame=121,setpts=PTS-STARTPTS,split[c][d];
[d]trim=start_frame=120,setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=4,trim=end_frame=96,gblur=sigma=14,eq=brightness=-0.22:saturation=0.6[e];
[a][b][c][e]concat=n=4:v=1,ass=자막.ass,format=yuv420p[v];
[0:a]apad,atrim=end=5.041667[p];[1:a]apad,atrim=end=5.041667[q];[2:a]apad,atrim=end=5.041667,afade=t=out:st=4.8:d=0.24[r];
[p][q][r][3:a]concat=n=4:v=0:a=1,alimiter=limit=0.9[o]" -map "[v]" -map "[o]" -r 24 -c:v libx264 -crf 17 -preset medium -c:a aac -b:a 192k -movflags +faststart ../../drama.mp4
