# Photos to Gaussian splats

Run `yarn start` from the Gaussian splats showcase and open `/reconstruction/`. The page needs WebGPU. Camera capture is available through the device's file picker on compatible mobile browsers. You can also select two to eight existing photos. Use overlapping views of a still subject and keep the lens, zoom and orientation fixed. The photo path assumes a centered pinhole camera and takes the horizontal field of view from the form. It does not estimate focal length or lens distortion.

**Run Bonsai capture** downloads the binary sparse model and photographs from the pinned Mip-NeRF 360 capture. The GPU SfM path receives the intrinsics and pixels of 12 photos from IDs 1–13, excluding photo 2. The COLMAP path receives the recorded cameras and sparse points. The default fits up to 1,024 splats for 360 updates at 288 × 192. The splat budget, training long edge and update count also apply to uploaded photos. Select **Compare 256 and 1,024 splats** under **Bonsai run** to fit both COLMAP budgets on the same registered subset. In comparison mode, photo 2 supplies the validation score used to choose the GPU SfM splat budget. Its COLMAP camera is aligned to the recovered first camera and seed baseline so both trained scenes can be rendered from the same physical view. The selector also offers the training cameras. Drag the canvas to orbit the selected view and scroll to zoom. Selecting a camera restores its captured view.

The displayed PSNR uses linear RGB from the differentiable training renderer. The canvas draws the exported scene with the production splat renderer. The selected camera’s original photograph appears alongside the render. Reconstructed distances are expressed in seed-baseline units.

Select **Compare camera coverage** to compare nearby cameras with 11 cameras sampled around the capture. Both fits use COLMAP and report linear-RGB PSNR on photos 2, 148, 72 and 201.

For a local mirror of the same Bonsai files, open `/reconstruction/?cameras=<binary-cameras-url>&images=<photo-base-url>`. The mirror needs browser CORS access. Keep the COLMAP files together as `cameras.bin`, `images.bin`, and `points3D.bin`.
