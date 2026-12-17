# 设定入库规范

先 mcp_list_references 与 mcp_list_assets 查重，更新沿用 referenceId。person/scene/prop 使用 ready 图片，voice 使用 ready 音频。第一张 assetIds[0] 是封面，不虚构 mainImage 字段。

本地素材按[上传指南](mcp-workflow.md#素材上传与检查)入库。生成结果已有 ready assetId 时直接关联，不再次上传。reference.upsert 参数为 referenceId、category、name、description、assetIds。名称用于识别。介绍写身份用途、外观不变量、材质颜色、空间/持物关系、声音特征与镜头注意事项。当前 details 不接受自造扩展字段。

完整读取旧介绍与素材列表后再更新，避免整段覆盖用户已有上下文。执行后读取验证字段和关联。候选先入库，作者确认由统筹的版本记录管理。

视频生产显式选择 referenceId、assetId、refKey，并依据模型配置 media role。设定介绍不会自动完整进入提示词，需要把有关不变量组织进 prompt。拼板只用于评审，生产参考应适配模型格式和参考数量上限。变更设定记录指纹并列出受影响镜头。
