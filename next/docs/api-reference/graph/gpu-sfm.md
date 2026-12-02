# @luma.gl/graph/gpu-sfm

`reconstructImagePair(device, width, height, views)` estimates relative camera pose and sparse scene geometry from two overlapping, undistorted images with known intrinsics. Pass an ordered pair of objects with an `imageId`, row-major grayscale `Float32Array` in \[0, 1], and pixel intrinsics `[fx, fy, cx, cy]`.

The returned `SparseReconstruction` contains cameras and points with their image observations. Coordinates use the first camera as the world frame and one unit between camera centers. `matchImagePair` exposes the WebGPU matching stage; `estimateTwoViewReconstruction` accepts correspondences directly for CPU pose recovery and triangulation.

Pass `{pyramidLevels: 3, maxDisplacementPixels: 96}` as the last argument to `matchImagePair` or `reconstructImagePair` to compare binary descriptors across power-of-two image scales. Each direction searches the cells inside a square displacement window measured in original-image pixels. Set the bound from the expected motion. Features outside the window cannot match. Pixel coordinates and camera intrinsics stay in the original image frame. The default is single-level exhaustive matching.

[Train Gaussian splats from a reconstruction](https://luma.gl/next/docs/api-reference/engine/splat-training.md)
